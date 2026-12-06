#pragma once

#include <algorithm>
#include <cstdint>
#include <optional>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

/**
 * The mount pipeline's rewrites of Fabric's mutation lists (MountPipeline.h), as templates over a
 * small traits type, so they don't depend on React Native and can be tested on their own
 * (cpp/test, `npm run test:cpp`).
 *
 * A traits type `T` provides:
 *   - types `Mutation`, `View` and `Tag`;
 *   - `kind(m)` (a MutationKind), `parentTag(m)`, `index(m)`, `oldView(m)`, `newView(m)`;
 *   - `tagOf(view)`, `sameView(a, b)`;
 *   - `create(view)`, `remove(parentTag, view, index)`, `insert(parentTag, view, index)`,
 *     `update(oldView, newView, parentTag)`, `erase(view)` (a Delete);
 *   - `setParentTag(m, tag)`, `setNewView(m, view)`;
 *   - `placeholder(like, tag)`: an empty plain view with `like`'s place and a new tag;
 *   - `shifted(view, dx, dy)`: the view with its frame moved;
 *   - `withTag(view, tag)`: the view (props, state, frame) with another tag.
 */
namespace solidnative {

enum class MutationKind { Create, Delete, Insert, Remove, Update };

struct MoveStats {
  uint64_t transactions = 0; // transactions with at least one move
  uint64_t moved = 0; // views kept across a Delete + Create
  uint64_t hoisted = 0; // Removes moved ahead of an Insert
  uint64_t keptChildren = 0; // Remove + Insert pairs dropped under a moved view
};

/**
 * Moves native views across parents instead of recreating them.
 *
 * The renderer keeps a node's tag when Solid moves it to another parent. Fabric's diff only
 * matches children within one parent, so it mounts such a move as a Remove + Delete from the
 * old parent and a Create + Insert into the new one, of the same tag, for the node and for
 * every node under it. React never reuses a tag across parents, and the platforms assume it:
 * Android runs every Delete after the rest of the transaction (it deletes the view it has just
 * created), and iOS recycles a deleted view.
 *
 * This rewrites those mutations into a move of the existing views:
 *   - Drops the Delete and the Create of every tag that has both, and mounts an Update from its
 *     old view to its new one in place of the Create (props, state, layout).
 *   - Keeps the Remove from the old parent and the Insert into the new one. Where the Insert
 *     comes first (the new parent's part of the tree was diffed first), or where a moved view's
 *     new children are inserted before its old ones are removed, it moves the parent's Removes
 *     ahead of those Inserts. Each parent's Removes use the indices from before the
 *     transaction, so they stay valid when moved together ahead of every Insert into it.
 *   - Drops the Removes and Inserts under a moved view whose children didn't change: they stay
 *     where they are.
 */
template <class T>
std::vector<typename T::Mutation> keepMovedViews(std::vector<typename T::Mutation> mutations, MoveStats *stats = nullptr) {
  using Tag = typename T::Tag;
  const auto n = mutations.size();
  std::unordered_map<Tag, size_t> deleteAt;
  std::unordered_map<Tag, size_t> createAt;
  for (size_t i = 0; i < n; i++) {
    const auto &m = mutations[i];
    if (T::kind(m) == MutationKind::Delete) {
      deleteAt.emplace(T::tagOf(T::oldView(m)), i);
    } else if (T::kind(m) == MutationKind::Create) {
      createAt.emplace(T::tagOf(T::newView(m)), i);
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
  std::unordered_map<Tag, size_t> insertAt;
  for (size_t i = 0; i < n; i++) {
    const auto &m = mutations[i];
    if (T::kind(m) == MutationKind::Remove) {
      removesOf[T::parentTag(m)].push_back(i);
      if (moved.contains(T::tagOf(T::oldView(m)))) {
        removeAt.emplace(T::tagOf(T::oldView(m)), i);
      }
    } else if (T::kind(m) == MutationKind::Insert) {
      insertsOf[T::parentTag(m)].push_back(i);
      if (moved.contains(T::tagOf(T::newView(m)))) {
        insertedInto.emplace(T::tagOf(T::newView(m)), T::parentTag(m));
        insertAt.emplace(T::tagOf(T::newView(m)), i);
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
    if (removes == removesOf.end() || inserts == insertsOf.end() || removes->second.size() != inserts->second.size()) {
      continue;
    }
    auto children = [&](const std::vector<size_t> &positions, bool old) {
      std::vector<std::pair<int, Tag>> list;
      list.reserve(positions.size());
      for (auto i : positions) {
        const auto &m = mutations[i];
        list.emplace_back(T::index(m), T::tagOf(old ? T::oldView(m) : T::newView(m)));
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

  // Where a parent's Removes must go: they use its indices from before the transaction, so they
  // go before the first Insert into it, and before a view moved out of it is inserted elsewhere
  // (Android can't insert a view that still has a parent). Fabric puts a parent's Removes before
  // its Inserts, but a moved view is two parents to Fabric: its new self, whose children may be
  // inserted first, and its old self, whose children are removed later.
  std::unordered_map<Tag, size_t> hoistTo;
  auto before = [&](Tag parent, size_t at) {
    auto [it, fresh] = hoistTo.try_emplace(parent, at);
    if (!fresh) {
      it->second = std::min(it->second, at);
    }
  };
  for (const auto &[parent, removes] : removesOf) {
    if (auto inserts = insertsOf.find(parent); inserts != insertsOf.end() && inserts->second.front() < removes.back()) {
      before(parent, inserts->second.front());
    }
  }
  for (const auto &[tag, r] : removeAt) {
    if (auto at = insertAt.find(tag); at != insertAt.end() && at->second < r) {
      before(T::parentTag(mutations[r]), at->second);
    }
  }
  std::unordered_map<size_t, std::vector<Tag>> hoistAt;
  for (const auto &[parent, at] : hoistTo) {
    hoistAt[at].push_back(parent);
  }

  std::vector<typename T::Mutation> out;
  out.reserve(n);
  // A moved view's Update goes right after its Insert, so it names the parent the view is in.
  std::unordered_map<Tag, typename T::Mutation> updateAfterInsert;
  uint64_t hoisted = 0;
  for (size_t i = 0; i < n; i++) {
    if (auto h = hoistAt.find(i); h != hoistAt.end()) {
      for (auto parent : h->second) {
        for (auto j : removesOf.at(parent)) {
          if (j > i && !done[j]) {
            out.push_back(mutations[j]);
            done[j] = true;
            hoisted++;
          }
        }
      }
    }
    if (done[i]) {
      continue;
    }
    done[i] = true;
    const auto &m = mutations[i];
    switch (T::kind(m)) {
      case MutationKind::Delete:
        if (moved.contains(T::tagOf(T::oldView(m)))) {
          continue;
        }
        break;
      case MutationKind::Create: {
        auto tag = T::tagOf(T::newView(m));
        if (!moved.contains(tag)) {
          break;
        }
        const auto &oldView = T::oldView(mutations[deleteAt.at(tag)]);
        if (!T::sameView(oldView, T::newView(m))) {
          auto into = insertedInto.find(tag);
          auto from = removeAt.find(tag);
          auto parentTag = into != insertedInto.end() ? into->second
              : from != removeAt.end()                ? T::parentTag(mutations[from->second])
                                                      : Tag{-1};
          auto update = T::update(oldView, T::newView(m), parentTag);
          // Its Insert is still to come (and not dropped: a kept child stays in its parent).
          if (auto at = insertAt.find(tag); at != insertAt.end() && at->second > i && !done[at->second]) {
            updateAfterInsert.emplace(tag, std::move(update));
          } else {
            out.push_back(std::move(update));
          }
        }
        continue;
      }
      default:
        break;
    }
    out.push_back(m);
    if (T::kind(m) == MutationKind::Insert) {
      if (auto u = updateAfterInsert.find(T::tagOf(T::newView(m))); u != updateAfterInsert.end()) {
        out.push_back(std::move(u->second));
        updateAfterInsert.erase(u);
      }
    }
  }

  if (stats != nullptr) {
    stats->transactions++;
    stats->moved += moved.size();
    stats->hoisted += hoisted;
    stats->keptChildren += keptChildren;
  }
  return out;
}

/**
 * What a transaction asks of `OverlayLifts::rewrite` (see there for what each does).
 *
 * These are asks, not commands, and a stage that makes them needn't track what came of them:
 * a lift whose offset is unknown, or a mounted view that can't be located, isn't lifted; a land
 * of a view that isn't lifted, or a release of one that isn't kept, is ignored. What's lifted
 * and kept is `OverlayLifts`'s alone.
 */
template <class T>
struct LiftRequests {
  using Tag = typename T::Tag;
  using View = typename T::View;
  /** Views whose Insert in this transaction should fly in the overlay. */
  std::unordered_set<Tag> lift{};
  /** Views to land back in their parent, with the view to mount there. */
  std::vector<std::pair<Tag, View>> land{};
  /** Views already mounted to fly in the overlay from now, with the view as it is on screen. */
  std::vector<std::pair<Tag, View>> liftMounted{};
  /**
   * Views Fabric deletes in this transaction to keep drawing in the overlay, with the view as it
   * was and its frame in page coordinates; their later Updates' frames are in page coordinates
   * too.
   */
  std::vector<std::pair<Tag, View>> keep{};
  /** Kept views to delete, with their subtree. */
  std::vector<Tag> release{};

  bool empty() const {
    return lift.empty() && land.empty() && liftMounted.empty() && keep.empty() && release.empty();
  }
};

/**
 * Views flying in a surface's overlay (docs/transitions.md, Overlay), for one surface.
 *
 * Fabric keeps a lifted view in its parent; natively it's in the overlay, and an empty placeholder
 * holds its index in the parent, so Fabric's indices there still hold. `rewrite` translates each
 * transaction for that:
 *   - An Insert of a tag in `lift` becomes: Create + Insert of a placeholder at the view's index,
 *     and an Insert of the view at the overlay's end, its frame shifted into the overlay's
 *     coordinates (`offset`).
 *   - Every later Insert and Remove in a lifted view's parent shifts the placeholder's index.
 *   - An Update of a lifted view goes to the overlay, shifted.
 *   - A Remove of a lifted view takes it out of the overlay; its placeholder is removed and
 *     deleted. A Delete without a Remove (its parent went) takes it out first too.
 *   - A tag in `land`: back from the overlay into its parent, at the placeholder's index, with the
 *     given view; the placeholder goes.
 *   - A tag in `liftMounted` (a view already mounted, with the view as it is on screen): taken
 *     out of its parent before the transaction's mutations, a placeholder put at its index, and
 *     inserted in the overlay. Where it is comes from the native tree as this class has sent it
 *     (`tree_`): Fabric's mutations name a view's parent and index only when it moves, and a
 *     flattened parent isn't the native one.
 *   - A tag in `keep` (a view Fabric deletes in this transaction, as it was, its frame in page
 *     coordinates): a copy of it and its subtree (new tags, the same props and state, from the
 *     transaction's Deletes) goes in the overlay; Fabric deletes the originals. Updates of the
 *     tag in later transactions go to the copy, their frames in page coordinates (shifted by
 *     `pageToOverlay`); in this one, to the original (to hide it where it still draws). A tag in
 *     `release` deletes the copy. A view flying a shared transition's crossfade out after its
 *     screen went. A copy, not the view: Android keeps a view in a parent that's under a
 *     removal transition (react-native-screens starts one on a popped screen's views), so the
 *     view can't move to the overlay.
 * An overlay created in the same transaction gets its inserts after its own Create and Insert.
 *
 * Every transaction goes through `rewrite`, lifted views or not, so the native tree stays known.
 */
template <class T>
class OverlayLifts {
 public:
  using Tag = typename T::Tag;
  using View = typename T::View;
  using Mutation = typename T::Mutation;

  /** Nothing lifted. */
  bool empty() const {
    return lifted_.empty() && kept_.empty();
  }
  /**
   * `tag`'s parent in the native tree: where a lifted view lands, else its parent as sent. Not
   * always its parent in the shadow tree: Fabric flattens views that only lay out.
   */
  std::optional<Tag> nativeParent(Tag tag) const {
    if (auto l = lifted_.find(tag); l != lifted_.end()) {
      return l->second.parentTag;
    }
    if (auto p = parentOf_.find(tag); p != parentOf_.end()) {
      return p->second;
    }
    return std::nullopt;
  }
  /** `tag`'s parent and index in the native tree, as sent; nullopt if it isn't in one. */
  std::optional<std::pair<Tag, int>> locate(Tag tag) const {
    auto p = parentOf_.find(tag);
    if (p == parentOf_.end()) {
      return std::nullopt;
    }
    const auto &kids = children_of(p->second);
    auto at = std::find(kids.begin(), kids.end(), tag);
    if (at == kids.end()) {
      return std::nullopt;
    }
    return std::pair<Tag, int>{p->second, static_cast<int>(at - kids.begin())};
  }
  bool lifted(Tag tag) const {
    return lifted_.contains(tag);
  }
  uint64_t liftedCount() const {
    return count_;
  }
  /** The overlay's children, bottom to top: lifted views by their tags, kept views by their copies'. */
  const std::vector<Tag> &overlayChildren() const {
    return children_;
  }
  /** Each kept view's copy in the overlay, as (copy's tag, view's tag). */
  std::vector<std::pair<Tag, Tag>> keptCopies() const {
    std::vector<std::pair<Tag, Tag>> out;
    for (const auto &[tag, k] : kept_) {
      if (k.last) {
        out.emplace_back(T::tagOf(*k.last), tag);
      }
    }
    return out;
  }

  /**
   * `offset(parentTag)`: the vector from `parentTag`'s coordinates to the overlay's, or nullopt
   * if unknown (then the view isn't lifted). `nextPlaceholder()`: a fresh tag. `pageToOverlay`:
   * the vector from page coordinates to the overlay's, for kept views.
   */
  template <class Offset, class NextTag>
  void rewrite(
      std::vector<Mutation> &mutations,
      Tag overlay,
      const LiftRequests<T> &requests,
      Offset offset,
      NextTag nextPlaceholder,
      std::pair<double, double> pageToOverlay = {0, 0}) {
    const auto &lift = requests.lift;
    const auto &land = requests.land;
    const auto &liftMounted = requests.liftMounted;
    const auto &keep = requests.keep;
    const auto &release = requests.release;
    if (requests.empty() && empty()) {
      observe(mutations);
      return;
    }
    auto overlayIndex = [&](Tag tag) {
      return static_cast<int>(std::find(children_.begin(), children_.end(), tag) - children_.begin());
    };
    auto shiftIndices = [&](Tag parentTag, int index, int by) {
      for (auto &[_, l] : lifted_) {
        if (l.parentTag == parentTag && (by > 0 ? index <= l.index : index < l.index)) {
          l.index += by;
        }
      }
    };
    auto unlift = [&](typename std::unordered_map<Tag, Lift>::iterator it, const View &view, std::vector<Mutation> &out, bool placeholderToo) {
      auto l = it->second;
      auto k = overlayIndex(it->first);
      out.push_back(T::remove(overlay, view, k));
      children_.erase(children_.begin() + k);
      if (placeholderToo) {
        out.push_back(T::remove(l.parentTag, l.placeholder, l.index));
      }
      out.push_back(T::erase(l.placeholder));
      lifted_.erase(it);
      return l;
    };

    bool overlayNew = std::any_of(mutations.begin(), mutations.end(), [&](const Mutation &m) {
      return T::kind(m) == MutationKind::Create && T::tagOf(T::newView(m)) == overlay;
    });
    std::vector<Mutation> late;
    std::vector<Mutation> out;
    out.reserve(mutations.size() + 4 * (lift.size() + land.size() + liftMounted.size()));
    // Views Fabric deletes in this transaction, kept: a copy of each, with its subtree, in the
    // overlay, under what this transaction lifts (a shared flight's own view goes above the
    // counterpart it crossfades from). The views as they were come from the transaction's Deletes. This transaction's
    // Updates of them still go to them (hiding the original).
    std::unordered_set<Tag> keptNow;
    if (!keep.empty()) {
      std::unordered_map<Tag, View> gone;
      for (const auto &m : mutations) {
        if (T::kind(m) == MutationKind::Delete) {
          gone.emplace(T::tagOf(T::oldView(m)), T::oldView(m));
        }
      }
      for (const auto &[tag, view] : keep) {
        if (kept_.contains(tag) || !gone.contains(tag)) {
          continue;
        }
        Kept k;
        std::unordered_map<Tag, Tag> copyOf;
        // Parents before children: each copy is created, then inserted into its parent's copy.
        std::vector<Tag> order = {tag};
        for (size_t n = 0; n < order.size(); n++) {
          for (auto child : children_of(order[n])) {
            if (gone.contains(child)) {
              order.push_back(child);
            }
          }
        }
        for (auto t : order) {
          auto copy = T::withTag(t == tag ? view : gone.at(t), nextPlaceholder());
          copyOf[t] = T::tagOf(copy);
          out.push_back(T::create(copy));
          k.copies.push_back(copy);
        }
        for (auto t : order) {
          int index = 0;
          for (auto child : children_of(t)) {
            if (copyOf.contains(child)) {
              out.push_back(T::insert(copyOf.at(t), k.copies[std::find(order.begin(), order.end(), child) - order.begin()], index++));
            }
          }
        }
        k.pageToOverlay = pageToOverlay;
        k.last = T::shifted(k.copies[0], pageToOverlay.first, pageToOverlay.second);
        (overlayNew ? late : out).push_back(T::insert(overlay, *k.last, static_cast<int>(children_.size())));
        children_.push_back(T::tagOf(*k.last));
        kept_.emplace(tag, std::move(k));
        keptNow.insert(tag);
        count_++;
      }
    }
    // Views already mounted: out of their parent, before the transaction's own mutations, whose
    // indices in that parent count the view where the placeholder now is.
    for (const auto &[tag, view] : liftMounted) {
      if (lifted_.contains(tag)) {
        continue;
      }
      auto where = locate(tag);
      if (!where) {
        continue;
      }
      auto [parentTag, index] = *where;
      auto d = offset(parentTag);
      if (!d) {
        continue;
      }
      auto placeholder = T::placeholder(view, nextPlaceholder());
      out.push_back(T::remove(parentTag, view, index));
      out.push_back(T::create(placeholder));
      out.push_back(T::insert(parentTag, placeholder, index));
      (overlayNew ? late : out).push_back(T::insert(overlay, T::shifted(view, d->first, d->second), static_cast<int>(children_.size())));
      children_.push_back(tag);
      lifted_[tag] = Lift{parentTag, index, placeholder};
      count_++;
    }
    for (auto &m : mutations) {
      switch (T::kind(m)) {
        case MutationKind::Insert: {
          auto tag = T::tagOf(T::newView(m));
          shiftIndices(T::parentTag(m), T::index(m), 1);
          if (lift.contains(tag) && !lifted_.contains(tag)) {
            if (auto d = offset(T::parentTag(m))) {
              auto placeholder = T::placeholder(T::newView(m), nextPlaceholder());
              out.push_back(T::create(placeholder));
              out.push_back(T::insert(T::parentTag(m), placeholder, T::index(m)));
              (overlayNew ? late : out)
                  .push_back(T::insert(overlay, T::shifted(T::newView(m), d->first, d->second), static_cast<int>(children_.size())));
              children_.push_back(tag);
              lifted_[tag] = Lift{T::parentTag(m), T::index(m), placeholder};
              count_++;
              continue;
            }
          }
          break;
        }
        case MutationKind::Remove: {
          auto it = lifted_.find(T::tagOf(T::oldView(m)));
          if (it != lifted_.end()) {
            auto l = unlift(it, T::oldView(m), out, true);
            shiftIndices(l.parentTag, l.index, -1);
            continue;
          }
          shiftIndices(T::parentTag(m), T::index(m), -1);
          break;
        }
        case MutationKind::Delete: {
          auto it = lifted_.find(T::tagOf(T::oldView(m)));
          if (it != lifted_.end()) {
            unlift(it, T::oldView(m), out, false);
          }
          break;
        }
        case MutationKind::Update: {
          if (auto k = kept_.find(T::tagOf(T::newView(m))); k != kept_.end() && !keptNow.contains(k->first)) {
            // To the copy, in page coordinates.
            auto next = T::withTag(T::shifted(T::newView(m), k->second.pageToOverlay.first, k->second.pageToOverlay.second), T::tagOf(*k->second.last));
            out.push_back(T::update(*k->second.last, next, overlay));
            k->second.last = next;
            continue;
          }
          auto it = lifted_.find(T::tagOf(T::newView(m)));
          if (it != lifted_.end()) {
            if (auto d = offset(it->second.parentTag)) {
              T::setNewView(m, T::shifted(T::newView(m), d->first, d->second));
            }
            T::setParentTag(m, overlay);
          }
          break;
        }
        default:
          break;
      }
      out.push_back(std::move(m));
    }
    out.insert(out.end(), std::make_move_iterator(late.begin()), std::make_move_iterator(late.end()));
    for (auto tag : release) {
      auto k = kept_.find(tag);
      if (k == kept_.end()) {
        continue;
      }
      auto at = overlayIndex(T::tagOf(*k->second.last));
      out.push_back(T::remove(overlay, *k->second.last, at));
      children_.erase(children_.begin() + at);
      for (const auto &copy : k->second.copies) {
        out.push_back(T::erase(copy));
      }
      kept_.erase(k);
    }
    for (const auto &[tag, view] : land) {
      auto it = lifted_.find(tag);
      if (it == lifted_.end()) {
        continue;
      }
      auto l = unlift(it, view, out, true);
      out.push_back(T::insert(l.parentTag, view, l.index));
    }
    mutations = std::move(out);
    observe(mutations);
  }

  /**
   * Applies a transaction sent to the surface to the native tree's copy, as Android's mount layer
   * runs it (Deletes last). `rewrite` does it; call it for a transaction sent without `rewrite`.
   */
  void observe(const std::vector<Mutation> &mutations) {
    std::vector<Tag> deletes;
    for (const auto &m : mutations) {
      switch (T::kind(m)) {
        case MutationKind::Insert: {
          auto tag = T::tagOf(T::newView(m));
          auto &kids = tree_[T::parentTag(m)];
          auto index = std::clamp(T::index(m), 0, static_cast<int>(kids.size()));
          kids.insert(kids.begin() + index, tag);
          parentOf_[tag] = T::parentTag(m);
          break;
        }
        case MutationKind::Remove: {
          auto tag = T::tagOf(T::oldView(m));
          auto p = tree_.find(T::parentTag(m));
          if (p != tree_.end()) {
            auto &kids = p->second;
            auto index = T::index(m);
            if (index >= 0 && index < static_cast<int>(kids.size()) && kids[index] == tag) {
              kids.erase(kids.begin() + index);
            } else {
              kids.erase(std::remove(kids.begin(), kids.end(), tag), kids.end());
            }
          }
          parentOf_.erase(tag);
          break;
        }
        case MutationKind::Delete:
          deletes.push_back(T::tagOf(T::oldView(m)));
          break;
        default:
          break;
      }
    }
    for (auto tag : deletes) {
      if (auto p = parentOf_.find(tag); p != parentOf_.end()) {
        if (auto kids = tree_.find(p->second); kids != tree_.end()) {
          kids->second.erase(std::remove(kids->second.begin(), kids->second.end(), tag), kids->second.end());
        }
        parentOf_.erase(p);
      }
      tree_.erase(tag);
    }
  }

 private:
  const std::vector<Tag> &children_of(Tag tag) const {
    static const std::vector<Tag> none;
    auto it = tree_.find(tag);
    return it == tree_.end() ? none : it->second;
  }

  struct Lift {
    Tag parentTag;
    int index; // the placeholder's (Fabric's view of the lifted view's) index in the parent
    View placeholder;
  };
  /** A kept view's copy in the overlay (`keep`), by the view's tag. */
  struct Kept {
    std::vector<View> copies; // the view's first, then its subtree's
    std::optional<View> last; // the copy as on screen, in the overlay
    std::pair<double, double> pageToOverlay{0, 0};
  };
  std::unordered_map<Tag, Kept> kept_;
  std::unordered_map<Tag, Lift> lifted_;
  std::vector<Tag> children_; // the overlay's children, in order
  // The native tree, as sent: each parent's children, and each child's parent.
  std::unordered_map<Tag, std::vector<Tag>> tree_;
  std::unordered_map<Tag, Tag> parentOf_;
  uint64_t count_ = 0;
};

} // namespace solidnative
