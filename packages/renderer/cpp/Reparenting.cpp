#include "Reparenting.h"

#include <glog/logging.h>
#include <react/renderer/mounting/ShadowTree.h>
#include <react/renderer/uimanager/UIManager.h>
#include <react/renderer/uimanager/UIManagerBinding.h>

#include <algorithm>
#include <mutex>
#include <unordered_map>
#include <unordered_set>
#include <vector>

namespace facebook::react {

ShadowViewMutationList keepMovedViews(ShadowViewMutationList mutations, ReparentStats *stats) {
  const auto n = mutations.size();
  std::unordered_map<Tag, size_t> deleteAt;
  std::unordered_map<Tag, size_t> createAt;
  for (size_t i = 0; i < n; i++) {
    const auto &m = mutations[i];
    if (m.type == ShadowViewMutation::Delete) {
      deleteAt.emplace(m.oldChildShadowView.tag, i);
    } else if (m.type == ShadowViewMutation::Create) {
      createAt.emplace(m.newChildShadowView.tag, i);
    }
  }
  if (deleteAt.empty() || createAt.empty()) {
    return mutations;
  }
  std::unordered_set<Tag> moved;
  for (const auto &[tag, _] : deleteAt) {
    if (createAt.contains(tag)) {
      moved.insert(tag);
    }
  }
  if (moved.empty()) {
    return mutations;
  }

  // Each parent's Removes and Inserts, in order; where each moved view is removed and inserted.
  std::unordered_map<Tag, std::vector<size_t>> removesOf;
  std::unordered_map<Tag, std::vector<size_t>> insertsOf;
  std::unordered_map<Tag, size_t> removeAt;
  std::unordered_map<Tag, Tag> insertedInto;
  for (size_t i = 0; i < n; i++) {
    const auto &m = mutations[i];
    if (m.type == ShadowViewMutation::Remove) {
      removesOf[m.parentTag].push_back(i);
      if (moved.contains(m.oldChildShadowView.tag)) {
        removeAt.emplace(m.oldChildShadowView.tag, i);
      }
    } else if (m.type == ShadowViewMutation::Insert) {
      insertsOf[m.parentTag].push_back(i);
      if (moved.contains(m.newChildShadowView.tag)) {
        insertedInto.emplace(m.newChildShadowView.tag, m.parentTag);
      }
    }
  }

  std::vector<bool> done(n, false);

  // A moved view had all its old children removed and its new ones inserted. Where those are the
  // same views in the same order, they stay put.
  uint64_t keptChildren = 0;
  for (auto parent : moved) {
    auto removes = removesOf.find(parent);
    auto inserts = insertsOf.find(parent);
    if (removes == removesOf.end() || inserts == insertsOf.end() ||
        removes->second.size() != inserts->second.size()) {
      continue;
    }
    auto children = [&](const std::vector<size_t> &positions, bool old) {
      std::vector<std::pair<int, Tag>> list;
      list.reserve(positions.size());
      for (auto i : positions) {
        const auto &m = mutations[i];
        list.emplace_back(m.index, (old ? m.oldChildShadowView : m.newChildShadowView).tag);
      }
      std::sort(list.begin(), list.end());
      return list;
    };
    auto before = children(removes->second, true);
    auto after = children(inserts->second, false);
    auto same = before == after;
    for (size_t k = 0; same && k < before.size(); k++) {
      same = before[k].first == static_cast<int>(k);
    }
    if (!same) {
      continue;
    }
    for (auto i : removes->second) {
      done[i] = true;
    }
    for (auto i : inserts->second) {
      done[i] = true;
    }
    keptChildren += before.size();
  }

  ShadowViewMutationList out;
  out.reserve(n);
  uint64_t hoisted = 0;
  uint64_t warnings = 0;
  for (size_t i = 0; i < n; i++) {
    if (done[i]) {
      continue;
    }
    done[i] = true;
    const auto &m = mutations[i];
    switch (m.type) {
      case ShadowViewMutation::Delete:
        if (moved.contains(m.oldChildShadowView.tag)) {
          continue;
        }
        break;
      case ShadowViewMutation::Create: {
        auto tag = m.newChildShadowView.tag;
        if (!moved.contains(tag)) {
          break;
        }
        const auto &oldView = mutations[deleteAt.at(tag)].oldChildShadowView;
        if (oldView != m.newChildShadowView) {
          auto into = insertedInto.find(tag);
          auto from = removeAt.find(tag);
          auto parentTag = into != insertedInto.end() ? into->second
              : from != removeAt.end()                ? mutations[from->second].parentTag
                                                      : Tag{-1};
          out.push_back(ShadowViewMutation::UpdateMutation(oldView, m.newChildShadowView, parentTag));
        }
        continue;
      }
      case ShadowViewMutation::Insert: {
        auto r = removeAt.find(m.newChildShadowView.tag);
        if (r == removeAt.end() || done[r->second]) {
          break;
        }
        // Inserted before it's removed: remove it, and everything else its old parent loses,
        // first.
        auto parent = mutations[r->second].parentTag;
        // The Removes use the old parent's indices from before the transaction: wrong if
        // something was already inserted into it.
        if (auto inserts = insertsOf.find(parent); inserts != insertsOf.end()) {
          for (auto j : inserts->second) {
            if (j < i) {
              warnings++;
            }
          }
        }
        for (auto j : removesOf.at(parent)) {
          if (j > i && !done[j]) {
            out.push_back(mutations[j]);
            done[j] = true;
            hoisted++;
          }
        }
        break;
      }
      default:
        break;
    }
    out.push_back(m);
  }

  if (warnings > 0) {
    LOG(WARNING) << "SolidNative: a move across parents hoisted Removes after " << warnings
                 << " Insert(s) into the same parent; the native views may be out of order";
  }
  if (stats != nullptr) {
    stats->transactions++;
    stats->moved += moved.size();
    stats->hoisted += hoisted;
    stats->keptChildren += keptChildren;
    stats->warnings += warnings;
  }
  return out;
}

bool ReparentingDelegate::shouldOverridePullTransaction() const {
  return true;
}

std::optional<MountingTransaction> ReparentingDelegate::pullTransaction(
    SurfaceId surfaceId,
    MountingTransaction::Number number,
    const TransactionTelemetry &telemetry,
    ShadowViewMutationList mutations) const {
  if (!mutations.empty()) {
    std::lock_guard lock(mutex_);
    mutations = keepMovedViews(std::move(mutations), &stats_);
  }
  return MountingTransaction{surfaceId, number, std::move(mutations), telemetry};
}

ReparentStats ReparentingDelegate::stats() const {
  std::lock_guard lock(mutex_);
  return stats_;
}

namespace {

struct Registration {
  std::mutex mutex;
  std::weak_ptr<UIManagerBinding> binding;
  std::shared_ptr<ReparentingDelegate> delegate;
};

/** Never destroyed: surfaces hold the delegate weakly, and may outlive a static's destructor. */
Registration &registration() {
  static auto *instance = new Registration();
  return *instance;
}

} // namespace

void ReparentingDelegate::registerWith(jsi::Runtime &rt) {
  auto binding = UIManagerBinding::getBinding(rt);
  if (!binding) {
    return;
  }
  auto &r = registration();
  std::lock_guard lock(r.mutex);
  if (r.binding.lock() == binding) {
    return;
  }
  r.binding = binding;
  if (!r.delegate) {
    r.delegate = std::make_shared<ReparentingDelegate>();
  }
  std::weak_ptr<const MountingOverrideDelegate> weak = r.delegate;
  auto &uiManager = binding->getUIManager();
  uiManager.getShadowTreeRegistry().enumerate(
      [&](const ShadowTree &tree, bool & /*stop*/) { tree.getMountingCoordinator()->setMountingOverrideDelegate(weak); });
  uiManager.addOnSurfaceStartCallback(
      [weak](const ShadowTree &tree) { tree.getMountingCoordinator()->setMountingOverrideDelegate(weak); });
}

} // namespace facebook::react
