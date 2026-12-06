// Tests for MountRewrites.h: the reparenting rewrite and the overlay lifts, against a fake native
// view tree that applies mutations the way Android's mount layer does, and reports where Android
// would throw or log a soft exception. Hand-written cases, then randomized ones.
//
// Run with `npm run test:cpp` (scripts/test-cpp.sh): built with the NDK, run on a device or
// emulator over adb, since there's no host C++ toolchain to rely on.

#include "../MountRewrites.h"

#include <cstdio>
#include <functional>
#include <map>
#include <random>
#include <set>
#include <sstream>
#include <string>
#include <vector>

using namespace solidnative;

// ---------------------------------------------------------------------------------------------
// Fake mutations

struct FView {
  int tag = -1;
  double x = 0, y = 0;
  int rev = 0; // props/state revision: an Update changes it
  bool placeholder = false;
  bool operator==(const FView &o) const {
    return tag == o.tag && x == o.x && y == o.y && rev == o.rev && placeholder == o.placeholder;
  }
};

struct FM {
  MutationKind kind;
  int parent = -1;
  int index = -1;
  FView oldV, newV;
};

struct FT {
  using Mutation = FM;
  using View = FView;
  using Tag = int;
  static MutationKind kind(const FM &m) { return m.kind; }
  static int parentTag(const FM &m) { return m.parent; }
  static int index(const FM &m) { return m.index; }
  static const FView &oldView(const FM &m) { return m.oldV; }
  static const FView &newView(const FM &m) { return m.newV; }
  static int tagOf(const FView &v) { return v.tag; }
  static bool sameView(const FView &a, const FView &b) { return a == b; }
  static FM create(const FView &v) { return {MutationKind::Create, -1, -1, {}, v}; }
  static FM erase(const FView &v) { return {MutationKind::Delete, -1, -1, v, {}}; }
  static FM insert(int p, const FView &v, int i) { return {MutationKind::Insert, p, i, {}, v}; }
  static FM remove(int p, const FView &v, int i) { return {MutationKind::Remove, p, i, v, {}}; }
  static FM update(const FView &a, const FView &b, int p) { return {MutationKind::Update, p, -1, a, b}; }
  static void setParentTag(FM &m, int p) { m.parent = p; }
  static void setNewView(FM &m, const FView &v) { m.newV = v; }
  static FView placeholder(const FView & /*like*/, int tag) { return FView{.tag = tag, .placeholder = true}; }
  static FView withTag(const FView &view, int tag) {
    FView copy = view;
    copy.tag = tag;
    return copy;
  }
  static FView shifted(FView v, double dx, double dy) {
    v.x += dx;
    v.y += dy;
    return v;
  }
};

std::string describe(const FM &m) {
  std::ostringstream s;
  switch (m.kind) {
    case MutationKind::Create: s << "Create " << m.newV.tag; break;
    case MutationKind::Delete: s << "Delete " << m.oldV.tag; break;
    case MutationKind::Insert: s << "Insert " << m.newV.tag << " into " << m.parent << " @" << m.index; break;
    case MutationKind::Remove: s << "Remove " << m.oldV.tag << " from " << m.parent << " @" << m.index; break;
    case MutationKind::Update: s << "Update " << m.newV.tag << " in " << m.parent; break;
  }
  return s.str();
}

std::string describe(const std::vector<FM> &ms) {
  std::string out;
  for (const auto &m : ms) out += "    " + describe(m) + "\n";
  return out;
}

// ---------------------------------------------------------------------------------------------
// A fake native view tree, with Android's rules

struct Native {
  struct Node {
    int parent = -1;
    std::vector<int> children;
    FView view;
  };
  std::map<int, Node> nodes;
  std::vector<std::string> errors;

  void add(int tag, int parent) {
    nodes[tag].view.tag = tag;
    nodes[tag].parent = parent;
    if (parent >= 0) nodes[parent].children.push_back(tag);
  }

  void fail(const std::string &what) { errors.push_back(what); }

  // SurfaceMountingManager: Deletes run after the rest of the transaction.
  void apply(const std::vector<FM> &ms) {
    std::vector<int> deletes;
    for (const auto &m : ms) {
      switch (m.kind) {
        case MutationKind::Create:
          if (nodes.contains(m.newV.tag)) fail("Create of existing view " + std::to_string(m.newV.tag));
          else nodes[m.newV.tag] = Node{.parent = -1, .children = {}, .view = m.newV};
          break;
        case MutationKind::Delete:
          deletes.push_back(m.oldV.tag);
          break;
        case MutationKind::Insert: {
          auto p = nodes.find(m.parent);
          auto c = nodes.find(m.newV.tag);
          if (p == nodes.end() || c == nodes.end()) {
            fail(describe(m) + ": no such view");
            break;
          }
          if (c->second.parent >= 0) {
            fail(describe(m) + ": already has a parent (" + std::to_string(c->second.parent) + ")");
            break;
          }
          if (m.index < 0 || m.index > static_cast<int>(p->second.children.size())) {
            fail(describe(m) + ": index out of range");
            break;
          }
          p->second.children.insert(p->second.children.begin() + m.index, m.newV.tag);
          c->second.parent = m.parent;
          c->second.view = m.newV;
          break;
        }
        case MutationKind::Remove: {
          auto p = nodes.find(m.parent);
          if (p == nodes.end()) {
            fail(describe(m) + ": no such parent");
            break;
          }
          auto &kids = p->second.children;
          // removeViewAt checks the tag at the index; a mismatch is a soft exception.
          if (m.index < 0 || m.index >= static_cast<int>(kids.size()) || kids[m.index] != m.oldV.tag) {
            fail(describe(m) + ": the view isn't at that index");
            break;
          }
          kids.erase(kids.begin() + m.index);
          nodes[m.oldV.tag].parent = -1;
          break;
        }
        case MutationKind::Update: {
          auto c = nodes.find(m.newV.tag);
          if (c == nodes.end()) {
            fail(describe(m) + ": no such view");
            break;
          }
          // updateLayout reads the parent's view manager from parentTag. A view between its Remove
          // and its Insert (a move's Update) has no parent yet; one in a parent must name it.
          if (c->second.parent >= 0 && c->second.parent != m.parent) {
            fail(describe(m) + ": its parent is " + std::to_string(c->second.parent));
          }
          c->second.view = m.newV;
          break;
        }
      }
    }
    std::set<int> deleted(deletes.begin(), deletes.end());
    for (auto tag : deletes) {
      auto c = nodes.find(tag);
      if (c == nodes.end()) {
        fail("Delete of missing view " + std::to_string(tag));
        continue;
      }
      // A view is deleted with its parent (no Remove), or detached first.
      if (c->second.parent >= 0 && !deleted.contains(c->second.parent)) {
        fail("Delete of " + std::to_string(tag) + ", still in " + std::to_string(c->second.parent));
      }
    }
    for (auto tag : deletes) {
      auto c = nodes.find(tag);
      if (c == nodes.end()) continue;
      if (c->second.parent >= 0 && nodes.contains(c->second.parent)) {
        auto &kids = nodes[c->second.parent].children;
        kids.erase(std::remove(kids.begin(), kids.end(), tag), kids.end());
      }
      nodes.erase(c);
    }
  }
};

// ---------------------------------------------------------------------------------------------
// A tiny test runner

int failures = 0;
int checks = 0;

void check(bool ok, const std::string &what) {
  checks++;
  if (!ok) {
    failures++;
    std::printf("FAIL: %s\n", what.c_str());
  }
}

// ---------------------------------------------------------------------------------------------
// Reparenting: hand-written cases

/** root 1 > containers 100, 200; 100 > 5 > 6. */
Native moveFixture() {
  Native n;
  n.add(1, -1);
  n.add(100, 1);
  n.add(200, 1);
  n.add(5, 100);
  n.add(6, 5);
  return n;
}

FView v(int tag, int rev = 0) { return FView{.tag = tag, .rev = rev}; }

void testMoveRemoveFirst() {
  // The old parent was diffed first: Remove, then Create + Insert.
  std::vector<FM> ms = {
      FT::remove(100, v(5), 0), FT::remove(5, v(6), 0), FT::erase(v(5)), FT::erase(v(6)),
      FT::create(v(5)),         FT::create(v(6)),       FT::insert(5, v(6), 0), FT::insert(200, v(5), 0),
  };
  MoveStats stats;
  auto out = keepMovedViews<FT>(ms, &stats);
  auto n = moveFixture();
  n.apply(out);
  check(n.errors.empty(), "move, Remove first: no native errors\n" + describe(out));
  check(n.nodes[200].children == std::vector<int>{5}, "move, Remove first: 5 is in 200");
  check(n.nodes[5].children == std::vector<int>{6}, "move, Remove first: 6 stays in 5");
  check(stats.moved == 2 && stats.keptChildren == 1, "move, Remove first: stats");
}

void testMoveInsertFirst() {
  // The new parent was diffed first: the Insert comes before the Remove.
  std::vector<FM> ms = {
      FT::create(v(5)),         FT::create(v(6)),       FT::insert(5, v(6), 0), FT::insert(200, v(5), 0),
      FT::remove(100, v(5), 0), FT::remove(5, v(6), 0), FT::erase(v(5)),        FT::erase(v(6)),
  };
  MoveStats stats;
  auto out = keepMovedViews<FT>(ms, &stats);
  auto n = moveFixture();
  n.apply(out);
  check(n.errors.empty(), "move, Insert first: no native errors\n" + describe(out));
  check(n.nodes[200].children == std::vector<int>{5}, "move, Insert first: 5 is in 200");
  check(stats.hoisted == 1, "move, Insert first: one Remove hoisted");
}

void testMoveWithNewChildren() {
  // The moved view's children changed (6 replaced by 7): those mutations stay.
  std::vector<FM> ms = {
      FT::remove(100, v(5), 0), FT::remove(5, v(6), 0), FT::erase(v(5)),        FT::erase(v(6)),
      FT::create(v(5, 1)),      FT::create(v(7)),       FT::insert(5, v(7), 0), FT::insert(200, v(5, 1), 0),
  };
  auto out = keepMovedViews<FT>(ms);
  auto n = moveFixture();
  n.apply(out);
  check(n.errors.empty(), "move with new children: no native errors\n" + describe(out));
  check(n.nodes[5].children == std::vector<int>{7}, "move with new children: 5 > 7");
  check(!n.nodes.contains(6), "move with new children: 6 deleted");
  check(n.nodes[5].view.rev == 1, "move with new children: 5 got its new props");
}

// ---------------------------------------------------------------------------------------------
// Reparenting: randomized, against a model of Fabric's diff
//
// Not Fabric's own differ: a model of the output properties keepMovedViews relies on. Within a
// parent, Removes come first, in descending index order (indices from before the transaction),
// then Inserts in ascending order. A child that changed parent is a removed subtree in the old
// parent (Remove + Delete of every node under it) and a created subtree in the new one (Create +
// Insert of every node). Parents are diffed in the new tree's depth-first order, so a move's
// Insert can come before or after its Remove. Kept children never reorder (no keyed moves).

using Tree = std::map<int, std::vector<int>>; // parent -> children; root is 1

struct Differ {
  const Tree &oldT, &newT;
  std::map<int, int> oldParent, newParent;
  std::vector<FM> out;
  std::map<int, int> rev; // per tag: its revision in the new tree

  Differ(const Tree &o, const Tree &n) : oldT(o), newT(n) {
    for (const auto &[p, kids] : o) for (auto c : kids) oldParent[c] = p;
    for (const auto &[p, kids] : n) for (auto c : kids) newParent[c] = p;
  }
  const std::vector<int> &kids(const Tree &t, int p) {
    static const std::vector<int> none;
    auto it = t.find(p);
    return it == t.end() ? none : it->second;
  }
  bool kept(int child, int parent) {
    return oldParent.contains(child) && newParent.contains(child) && oldParent[child] == parent && newParent[child] == parent;
  }
  void removeSubtree(int parent, int tag, int index) {
    out.push_back(FT::remove(parent, v(tag), index));
    const auto &ks = kids(oldT, tag);
    for (int i = static_cast<int>(ks.size()) - 1; i >= 0; i--) removeSubtree(tag, ks[i], i);
    out.push_back(FT::erase(v(tag)));
  }
  void createSubtree(int parent, int tag, int index) {
    out.push_back(FT::create(v(tag, rev[tag])));
    const auto &ks = kids(newT, tag);
    for (int i = 0; i < static_cast<int>(ks.size()); i++) createSubtree(tag, ks[i], i);
    out.push_back(FT::insert(parent, v(tag, rev[tag]), index));
  }
  void diff(int parent) {
    const auto &before = kids(oldT, parent);
    const auto &after = kids(newT, parent);
    for (int i = static_cast<int>(before.size()) - 1; i >= 0; i--) {
      if (!kept(before[i], parent)) removeSubtree(parent, before[i], i);
    }
    for (int j = 0; j < static_cast<int>(after.size()); j++) {
      if (!kept(after[j], parent)) createSubtree(parent, after[j], j);
    }
    for (auto c : after) {
      if (kept(c, parent)) diff(c);
    }
  }
};

void randomMoves(unsigned seed) {
  std::mt19937 rng(seed);
  auto pick = [&](int n) { return static_cast<int>(rng() % static_cast<unsigned>(n)); };
  // A random tree of 2..14 nodes under the root.
  Tree oldT;
  std::vector<int> all = {1};
  int nodes = 2 + pick(13);
  for (int i = 0; i < nodes; i++) {
    int tag = 10 + i * 2;
    int parent = all[pick(static_cast<int>(all.size()))];
    oldT[parent].push_back(tag);
    all.push_back(tag);
  }
  // The new tree: some subtrees move to other parents, some go, some new nodes come.
  Tree newT = oldT;
  std::map<int, int> oldParentOf;
  for (const auto &[p, kids] : oldT) for (auto c : kids) oldParentOf[c] = p;
  std::map<int, int> parentOf;
  auto reindex = [&]() {
    parentOf.clear();
    for (const auto &[p, kids] : newT) for (auto c : kids) parentOf[c] = p;
  };
  reindex();
  auto inSubtree = [&](int tag, int root) {
    for (int t = tag; t != 1; t = parentOf[t]) if (t == root) return true;
    return false;
  };
  auto present = [&]() {
    std::vector<int> list;
    for (const auto &[c, _] : parentOf) list.push_back(c);
    return list;
  };
  int ops = 1 + pick(4);
  int nextTag = 1001;
  for (int k = 0; k < ops; k++) {
    auto live = present();
    if (live.empty()) break;
    int what = pick(3);
    if (what == 0) { // move a subtree to another parent
      int tag = live[pick(static_cast<int>(live.size()))];
      std::vector<int> targets = {1};
      for (auto t : live) if (!inSubtree(t, tag)) targets.push_back(t);
      int to = targets[pick(static_cast<int>(targets.size()))];
      // Back into its old parent would be a reorder there, which the model differ doesn't do.
      if (to == parentOf[tag] || oldParentOf[tag] == to) continue;
      auto &from = newT[parentOf[tag]];
      from.erase(std::find(from.begin(), from.end(), tag));
      auto &into = newT[to];
      into.insert(into.begin() + pick(static_cast<int>(into.size()) + 1), tag);
    } else if (what == 1) { // remove a subtree
      int tag = live[pick(static_cast<int>(live.size()))];
      auto &from = newT[parentOf[tag]];
      from.erase(std::find(from.begin(), from.end(), tag));
      std::function<void(int)> drop = [&](int t) {
        auto it = newT.find(t);
        if (it == newT.end()) return;
        auto ks = it->second;
        newT.erase(it);
        for (auto c : ks) drop(c);
      };
      drop(tag);
    } else { // a new node
      std::vector<int> targets = {1};
      for (auto t : live) targets.push_back(t);
      int to = targets[pick(static_cast<int>(targets.size()))];
      auto &into = newT[to];
      into.insert(into.begin() + pick(static_cast<int>(into.size()) + 1), nextTag++);
    }
    reindex();
  }

  Differ d(oldT, newT);
  for (auto t : present()) d.rev[t] = pick(2); // some moved views get new props
  d.diff(1);
  MoveStats stats;
  auto out = keepMovedViews<FT>(d.out, &stats);

  Native n;
  n.add(1, -1);
  std::function<void(int)> build = [&](int p) {
    auto it = oldT.find(p);
    if (it == oldT.end()) return;
    for (auto c : it->second) {
      n.add(c, p);
      build(c);
    }
  };
  build(1);
  std::set<int> before;
  for (const auto &[t, _] : n.nodes) before.insert(t);
  n.apply(out);

  auto dump = [](const Tree &t) {
    std::string out;
    for (const auto &[p, kids] : t) {
      out += "    " + std::to_string(p) + " >";
      for (auto c : kids) out += " " + std::to_string(c);
      out += "\n";
    }
    return out;
  };
  std::string where = "seed " + std::to_string(seed) + "\n  old tree:\n" + dump(oldT) + "  new tree:\n" + dump(newT) + "  Fabric:\n" + describe(d.out) + "  rewritten:\n" + describe(out);
  check(n.errors.empty(), "random moves: native errors (" + (n.errors.empty() ? "" : n.errors[0]) + ")\n  " + where);
  bool same = true;
  for (const auto &[p, kids] : newT) {
    if (!kids.empty() && (!n.nodes.contains(p) || n.nodes[p].children != kids)) same = false;
  }
  for (const auto &[t, node] : n.nodes) {
    auto it = newT.find(t);
    if (!node.children.empty() && (it == newT.end() || it->second != node.children)) same = false;
  }
  check(same, "random moves: the native tree is the new tree\n  " + where);
}

// ---------------------------------------------------------------------------------------------
// Overlay lifts: hand-written cases

constexpr int ROOT = 1;
constexpr int OVERLAY = 9;

std::optional<std::pair<double, double>> offsetOf(int parent) { return std::make_pair(parent * 1.0, parent * 0.5); }

struct LiftFixture {
  Native native;
  OverlayLifts<FT> lifts;
  int nextPlaceholder = 1000000003;
  LiftFixture() {
    native.add(ROOT, -1);
    native.add(100, ROOT);
    native.add(200, ROOT);
    native.add(OVERLAY, ROOT);
  }
  void run(
      std::vector<FM> ms,
      std::unordered_set<int> lift = {},
      std::vector<std::pair<int, FView>> land = {},
      std::vector<std::pair<int, FView>> liftMounted = {},
      std::vector<std::pair<int, FView>> keep = {},
      std::vector<int> release = {}) {
    LiftRequests<FT> requests{.lift = lift, .land = land, .liftMounted = liftMounted, .keep = keep, .release = release};
    lifts.rewrite(
        ms, OVERLAY, requests, offsetOf,
        [&] {
          auto tag = nextPlaceholder;
          nextPlaceholder += 10;
          return tag;
        },
        {-3, -4});
    native.apply(ms);
  }
};

void testLiftAndLand() {
  LiftFixture f;
  f.run({FT::create(v(5)), FT::insert(100, v(5), 0)});
  // 5 moves to 200, after 7: lifted.
  f.run({FT::create(v(7)), FT::insert(200, v(7), 0), FT::remove(100, v(5), 0), FT::insert(200, v(5), 1)}, {5});
  check(f.native.errors.empty(), "lift: no native errors");
  check(f.native.nodes[5].parent == OVERLAY, "lift: 5 is in the overlay");
  check(f.native.nodes[5].view.x == 200 && f.native.nodes[5].view.y == 100, "lift: 5's frame is in overlay coordinates");
  auto kids = f.native.nodes[200].children;
  check(kids.size() == 2 && kids[0] == 7 && f.native.nodes[kids[1]].view.placeholder, "lift: a placeholder holds 5's index");
  // A frame Update goes to the overlay; an Insert before the placeholder shifts its index.
  f.run({FT::update(v(5), FView{.tag = 5, .x = 3}, 200), FT::create(v(8)), FT::insert(200, v(8), 0)});
  check(f.native.errors.empty(), "lift: Updates and Inserts while lifted");
  check(f.native.nodes[5].view.x == 203, "lift: the Update is shifted");
  // Landing: back at index 2, after 8 and 7.
  f.run({}, {}, {{5, v(5)}});
  check(f.native.errors.empty(), "land: no native errors");
  check(f.native.nodes[200].children == std::vector<int>({8, 7, 5}), "land: 5 is back at its index");
  check(f.native.nodes[OVERLAY].children.empty() && f.lifts.empty(), "land: the overlay is empty");
}

void testLiftedViewRemoved() {
  LiftFixture f;
  f.run({FT::create(v(5)), FT::insert(100, v(5), 0)});
  f.run({FT::remove(100, v(5), 0), FT::insert(200, v(5), 0)}, {5});
  f.run({FT::remove(200, v(5), 0), FT::erase(v(5))});
  check(f.native.errors.empty(), "lifted view removed: no native errors");
  check(!f.native.nodes.contains(5) && f.native.nodes[200].children.empty(), "lifted view removed: it and its placeholder are gone");
}

void testLiftedViewDeletedWithParent() {
  LiftFixture f;
  f.run({FT::create(v(50)), FT::insert(200, v(50), 0), FT::create(v(5)), FT::insert(100, v(5), 0)});
  f.run({FT::remove(100, v(5), 0), FT::insert(50, v(5), 0)}, {5});
  // 50 goes, and 5 with it: no Remove for 5.
  f.run({FT::remove(200, v(50), 0), FT::erase(v(50)), FT::erase(v(5))});
  check(f.native.errors.empty(), "deleted with its parent: no native errors\n" + (f.native.errors.empty() ? "" : f.native.errors[0]));
  check(!f.native.nodes.contains(5) && f.native.nodes[OVERLAY].children.empty(), "deleted with its parent: out of the overlay");
}

void testLiftMounted() {
  LiftFixture f;
  f.run({FT::create(v(5)), FT::insert(100, v(5), 0), FT::create(v(6)), FT::insert(100, v(6), 1), FT::create(v(7)), FT::insert(100, v(7), 2)});
  check(f.lifts.locate(6) == std::make_pair(100, 1), "mounted lift: the copy of the native tree knows where 6 is");
  check(f.lifts.nativeParent(6) == 100 && !f.lifts.nativeParent(42), "mounted lift: 6's native parent is 100; 42 has none");
  // 6 flies from where it is: lifted with no Insert of its own, and its Update in the same
  // transaction goes to the overlay.
  f.run({FT::update(v(6), FView{.tag = 6, .x = 4}, 100)}, {}, {}, {{6, v(6)}});
  check(f.native.errors.empty(), "mounted lift: no native errors\n" + (f.native.errors.empty() ? "" : f.native.errors[0]));
  check(f.native.nodes[6].parent == OVERLAY && f.native.nodes[6].view.x == 104, "mounted lift: 6 is in the overlay, its Update shifted");
  check(f.lifts.nativeParent(6) == 100, "mounted lift: a lifted view's native parent is where it lands");
  auto kids = f.native.nodes[100].children;
  check(kids.size() == 3 && kids[0] == 5 && f.native.nodes[kids[1]].view.placeholder && kids[2] == 7, "mounted lift: a placeholder holds 6's index");
  // Fabric still counts 6 at index 1: removing 7 at 2 and inserting 8 at 0 work around it.
  f.run({FT::remove(100, v(7), 2), FT::erase(v(7)), FT::create(v(8)), FT::insert(100, v(8), 0)});
  f.run({}, {}, {{6, v(6)}});
  check(f.native.errors.empty(), "mounted lift, landed: no native errors");
  check(f.native.nodes[100].children == std::vector<int>({8, 5, 6}), "mounted lift, landed: 6 is back at its index");
  // Asking again for a view not in the tree, or already lifted, does nothing.
  f.run({}, {}, {}, {{42, v(42)}});
  check(f.native.errors.empty() && f.lifts.empty(), "mounted lift: an unknown view isn't lifted");
}

void testKeep() {
  LiftFixture f;
  // 100 holds 4, 5 (with children 50 and 51, and 52 under 50) and 6.
  f.run({FT::create(v(4)), FT::insert(100, v(4), 0), FT::create(v(5)), FT::insert(100, v(5), 1), FT::create(v(50)), FT::insert(5, v(50), 0),
         FT::create(v(51)), FT::insert(5, v(51), 1), FT::create(v(52)), FT::insert(50, v(52), 0), FT::create(v(6)), FT::insert(100, v(6), 2)});
  // 100 goes with everything in it (a popped screen); 5 is kept, at page (10, 20).
  f.run({FT::remove(ROOT, v(100), 0), FT::erase(v(100)), FT::erase(v(4)), FT::erase(v(5)), FT::erase(v(50)), FT::erase(v(51)), FT::erase(v(52)),
         FT::erase(v(6))},
        {}, {}, {}, {{5, FView{.tag = 5, .x = 10, .y = 20}}});
  check(f.native.errors.empty(), "keep: no native errors\n" + (f.native.errors.empty() ? "" : f.native.errors[0]));
  check(!f.native.nodes.contains(5) && !f.native.nodes.contains(100), "keep: Fabric's views are deleted");
  auto &overlay = f.native.nodes[OVERLAY].children;
  check(overlay.size() == 1, "keep: a copy is in the overlay");
  if (overlay.size() != 1) return;
  int copy = overlay[0];
  check(f.native.nodes[copy].view.x == 7 && f.native.nodes[copy].view.y == 16, "keep: its frame is page coordinates, shifted into the overlay's");
  auto kids = f.native.nodes[copy].children;
  check(kids.size() == 2 && f.native.nodes[kids[0]].children.size() == 1, "keep: its subtree is copied, in order");
  // Updates of 5 go to the copy, in page coordinates.
  f.run({FT::update(v(5), FView{.tag = 5, .x = 30, .y = 40, .rev = 1}, 100)});
  check(f.native.errors.empty() && f.native.nodes[copy].view.x == 27 && f.native.nodes[copy].view.y == 36 && f.native.nodes[copy].view.rev == 1,
        "keep: an Update goes to the copy, shifted\n" + (f.native.errors.empty() ? "" : f.native.errors[0]));
  f.run({}, {}, {}, {}, {}, {5});
  check(f.native.errors.empty(), "keep, released: no native errors\n" + (f.native.errors.empty() ? "" : f.native.errors[0]));
  check(f.native.nodes[OVERLAY].children.empty() && !f.native.nodes.contains(copy) && !f.native.nodes.contains(kids[0]), "keep, released: the copies are deleted");
  check(f.lifts.empty(), "keep, released: nothing left");
}

void testKeepFromLiveParent() {
  LiftFixture f;
  f.run({FT::create(v(4)), FT::insert(100, v(4), 0), FT::create(v(5)), FT::insert(100, v(5), 1), FT::create(v(6)), FT::insert(100, v(6), 2)});
  f.run({FT::remove(100, v(5), 1), FT::erase(v(5)), FT::create(v(7)), FT::insert(100, v(7), 2)}, {}, {}, {}, {{5, FView{.tag = 5}}});
  check(f.native.errors.empty(), "keep from a live parent: no native errors\n" + (f.native.errors.empty() ? "" : f.native.errors[0]));
  check(f.native.nodes[100].children == std::vector<int>({4, 6, 7}) && f.native.nodes[OVERLAY].children.size() == 1, "keep from a live parent: a copy flies");
  // Not deleted by Fabric in this transaction: nothing to copy.
  f.run({}, {}, {}, {}, {{4, FView{.tag = 4}}});
  check(f.native.nodes[OVERLAY].children.size() == 1, "keep: a view Fabric doesn't delete isn't kept");
  f.run({}, {}, {}, {}, {}, {5});
  check(f.native.errors.empty() && f.native.nodes[OVERLAY].children.empty(), "keep from a live parent, released");
}

void testKeepUnderLifted() {
  LiftFixture f;
  f.run({FT::create(v(5)), FT::insert(100, v(5), 0), FT::create(v(8)), FT::insert(200, v(8), 0)});
  // A pop: 100's 5 is kept, and 8 (the screen below) is lifted to fly back over it.
  f.run({FT::remove(ROOT, v(100), 0), FT::erase(v(100)), FT::erase(v(5))}, {}, {}, {{8, FView{.tag = 8}}}, {{5, FView{.tag = 5}}});
  auto &overlay = f.native.nodes[OVERLAY].children;
  check(f.native.errors.empty() && overlay.size() == 2 && overlay[1] == 8, "keep: the copy goes under the view lifted with it");
}

// Requests are asks: landing, lifting or releasing what can't be is ignored (MountRewrites.h,
// `LiftRequests`), so a stage needn't track what came of them.
void testRequestsAreAsks() {
  LiftFixture f;
  f.run({FT::create(v(5)), FT::insert(100, v(5), 0)});
  // A land of a view that isn't lifted, a release of one that isn't kept, a mounted lift of one
  // that isn't mounted: nothing happens.
  f.run({}, {}, {{5, v(5)}}, {{9, v(9)}}, {}, {5, 9});
  check(f.native.errors.empty(), "asks: no native errors");
  check(f.native.nodes[100].children == std::vector<int>({5}) && f.lifts.empty(), "asks: nothing moved");
  // A lift whose parent has no offset: inserted where Fabric puts it.
  OverlayLifts<FT> lifts;
  std::vector<FM> ms = {FT::create(v(6)), FT::insert(100, v(6), 0)};
  int next = 1000000003;
  lifts.rewrite(ms, OVERLAY, LiftRequests<FT>{.lift = {6}}, [](int) { return std::optional<std::pair<double, double>>{}; }, [&] { return next += 10; });
  check(ms.size() == 2 && !lifts.lifted(6), "asks: no offset, not lifted");
}

void testOverlayCreatedInTheSameTransaction() {
  Native native;
  native.add(ROOT, -1);
  native.add(100, ROOT);
  native.add(200, ROOT);
  native.add(5, 100);
  OverlayLifts<FT> lifts;
  std::vector<FM> ms = {FT::remove(100, v(5), 0), FT::insert(200, v(5), 0), FT::create(v(OVERLAY)), FT::insert(ROOT, v(OVERLAY), 2)};
  int next = 1000000003;
  lifts.rewrite(ms, OVERLAY, LiftRequests<FT>{.lift = {5}}, offsetOf, [&] { return next += 10; });
  native.apply(ms);
  check(native.errors.empty(), "new overlay: no native errors\n" + describe(ms));
  check(native.nodes[5].parent == OVERLAY, "new overlay: 5 is in it");
}

// ---------------------------------------------------------------------------------------------
// Overlay lifts: randomized
//
// Random valid Fabric transactions over a tree under two containers (Fabric already rewritten
// for moves, so a move is a Remove + Insert of the same tag): new views, removed subtrees (with
// or without Removes under the top), moves within and across parents, frame Updates. Moves
// across parents are lifted at random; lifted views land at random. After each transaction the
// native tree must be Fabric's tree, with lifted views in the overlay, placeholders at their
// indices, and lifted frames shifted.

void randomLifts(unsigned seed) {
  std::mt19937 rng(seed);
  auto pick = [&](int n) { return static_cast<int>(rng() % static_cast<unsigned>(n)); };
  Native fabric; // Fabric's view of the tree: what the unrewritten mutations give
  Native native;
  for (auto *t : {&fabric, &native}) {
    t->add(ROOT, -1);
    t->add(100, ROOT);
    t->add(200, ROOT);
    t->add(OVERLAY, ROOT);
  }
  OverlayLifts<FT> lifts;
  int nextTag = 10;
  int nextPlaceholder = 1000000003;
  // Each step's mutations and their rewrite, turned into text only for a failure.
  std::vector<std::pair<std::vector<FM>, std::vector<FM>>> history;
  auto log = [&]() {
    std::string out;
    for (size_t i = 0; i < history.size(); i++) {
      out += "  step " + std::to_string(i) + ":\n" + describe(history[i].first) + "  rewritten:\n" + describe(history[i].second);
    }
    return out;
  };

  auto live = [&]() {
    std::vector<int> list;
    for (const auto &[t, _] : fabric.nodes) if (t != ROOT && t != OVERLAY && t != 100 && t != 200) list.push_back(t);
    return list;
  };
  for (int step = 0; step < 30; step++) {
    std::vector<FM> ms;
    std::unordered_set<int> lift;
    std::vector<std::pair<int, FView>> land;
    Native scratch = fabric; // to generate valid indices as the transaction goes
    auto emit = [&](FM m) {
      scratch.apply({m});
      ms.push_back(m);
    };
    int ops = 1 + pick(4);
    for (int k = 0; k < ops; k++) {
      std::vector<int> nodes;
      for (const auto &[t, _] : scratch.nodes) if (t != ROOT && t != OVERLAY && t != 100 && t != 200 && scratch.nodes[t].parent >= 0) nodes.push_back(t);
      std::vector<int> parents = {100, 200};
      for (auto t : nodes) parents.push_back(t);
      int what = pick(5);
      if (what == 0 || nodes.empty()) { // a new view
        int p = parents[pick(static_cast<int>(parents.size()))];
        int tag = nextTag;
        nextTag += 2;
        emit(FT::create(v(tag)));
        emit(FT::insert(p, v(tag), pick(static_cast<int>(scratch.nodes[p].children.size()) + 1)));
      } else if (what == 1) { // remove a subtree
        int tag = nodes[pick(static_cast<int>(nodes.size()))];
        int p = scratch.nodes[tag].parent;
        auto &kids = scratch.nodes[p].children;
        int i = static_cast<int>(std::find(kids.begin(), kids.end(), tag) - kids.begin());
        bool removesUnder = pick(2) == 0;
        std::vector<int> subtree;
        std::function<void(int)> collect = [&](int t) {
          subtree.push_back(t);
          for (auto c : scratch.nodes[t].children) collect(c);
        };
        collect(tag);
        emit(FT::remove(p, v(tag), i));
        if (removesUnder) {
          for (auto t : subtree) {
            auto ks = scratch.nodes[t].children;
            for (int j = static_cast<int>(ks.size()) - 1; j >= 0; j--) emit(FT::remove(t, v(ks[j]), j));
          }
        }
        for (auto t : subtree) emit(FT::erase(v(t)));
        // The scratch tree runs Deletes at the end; drop them now so later ops don't see them.
        for (auto t : subtree) {
          if (scratch.nodes.contains(t) && scratch.nodes[t].parent >= 0) {
            auto &ks = scratch.nodes[scratch.nodes[t].parent].children;
            ks.erase(std::remove(ks.begin(), ks.end(), t), ks.end());
          }
          scratch.nodes.erase(t);
        }
      } else if (what == 2 || what == 3) { // move within or across parents
        int tag = nodes[pick(static_cast<int>(nodes.size()))];
        int p = scratch.nodes[tag].parent;
        std::vector<int> targets;
        for (auto t : parents) {
          bool under = false;
          for (int u = t; u >= 0; u = scratch.nodes[u].parent) if (u == tag) under = true;
          if (!under) targets.push_back(t);
        }
        int to = what == 2 ? p : targets[pick(static_cast<int>(targets.size()))];
        auto &kids = scratch.nodes[p].children;
        int i = static_cast<int>(std::find(kids.begin(), kids.end(), tag) - kids.begin());
        emit(FT::remove(p, v(tag), i));
        emit(FT::insert(to, v(tag), pick(static_cast<int>(scratch.nodes[to].children.size()) + 1)));
        if (to != p && pick(3) != 0) lift.insert(tag);
      } else { // a frame Update
        int tag = nodes[pick(static_cast<int>(nodes.size()))];
        emit(FT::update(v(tag), FView{.tag = tag, .x = static_cast<double>(pick(50)), .rev = step}, scratch.nodes[tag].parent));
      }
    }
    for (auto t : live()) {
      if (lifts.lifted(t) && pick(3) == 0) land.emplace_back(t, fabric.nodes[t].view);
    }
    // A mounted view flies from where it is (a shared counterpart flying back), as on screen
    // before this transaction, which may also move or remove it.
    std::vector<std::pair<int, FView>> liftMounted;
    if (pick(3) == 0) {
      std::vector<int> mounted;
      for (auto t : live()) {
        if (!lifts.lifted(t) && fabric.nodes[t].parent >= 0) mounted.push_back(t);
      }
      if (!mounted.empty()) {
        int t = mounted[pick(static_cast<int>(mounted.size()))];
        liftMounted.emplace_back(t, fabric.nodes[t].view);
        // Not landed in the same transaction.
        land.erase(std::remove_if(land.begin(), land.end(), [&](const auto &l) { return l.first == t; }), land.end());
      }
    }

    fabric.apply(ms);
    auto rewritten = ms;
    lifts.rewrite(
        rewritten, OVERLAY, LiftRequests<FT>{.lift = lift, .land = land, .liftMounted = liftMounted}, offsetOf,
        [&] {
          auto tag = nextPlaceholder;
          nextPlaceholder += 10;
          return tag;
        });
    native.apply(rewritten);
    history.emplace_back(ms, rewritten);
    // A landing's frame is the Fabric view given; apply it to Fabric's tree too.
    for (const auto &[t, view] : land) {
      if (auto it = fabric.nodes.find(t); it != fabric.nodes.end()) it->second.view = view;
    }

    std::string where = "seed " + std::to_string(seed) + " step " + std::to_string(step);
    if (!native.errors.empty()) {
      check(false, "random lifts: native error: " + native.errors[0] + "\n  " + where + "\n" + log());
      return;
    }
    // Native == Fabric, with lifted views swapped for their placeholders.
    bool ok = true;
    std::string why;
    std::map<int, int> placeholderOf;
    for (const auto &[t, node] : fabric.nodes) {
      if (t == ROOT) continue;
      if (!native.nodes.contains(t)) {
        ok = false;
        why = "missing view " + std::to_string(t);
        break;
      }
      const auto &nn = native.nodes[t];
      if (lifts.lifted(t)) {
        if (nn.parent != OVERLAY) {
          ok = false;
          why = std::to_string(t) + " is lifted but not in the overlay";
        }
        auto d = offsetOf(node.parent);
        if (nn.view.x != node.view.x + d->first || nn.view.y != node.view.y + d->second) {
          ok = false;
          why = std::to_string(t) + "'s lifted frame isn't shifted";
        }
      }
    }
    for (const auto &[p, node] : fabric.nodes) {
      if (!ok) break;
      if (p == OVERLAY) continue;
      std::vector<int> mapped;
      for (auto c : native.nodes[p].children) {
        if (native.nodes[c].view.placeholder) {
          // The placeholder stands for the lifted view Fabric has at that index.
          int i = static_cast<int>(mapped.size());
          mapped.push_back(i < static_cast<int>(node.children.size()) && lifts.lifted(node.children[i]) ? node.children[i] : -c);
        } else {
          mapped.push_back(c);
        }
      }
      if (mapped != node.children) {
        ok = false;
        why = "children of " + std::to_string(p) + " differ";
      }
    }
    int placeholders = 0;
    for (const auto &[t, node] : native.nodes) placeholders += node.view.placeholder ? 1 : 0;
    int liftedNow = 0;
    for (const auto &[t, _] : fabric.nodes) liftedNow += lifts.lifted(t) ? 1 : 0;
    if (ok && placeholders != liftedNow) {
      ok = false;
      why = std::to_string(placeholders) + " placeholders for " + std::to_string(liftedNow) + " lifted views";
    }
    if (ok && static_cast<int>(native.nodes[OVERLAY].children.size()) != liftedNow) {
      ok = false;
      why = "the overlay has " + std::to_string(native.nodes[OVERLAY].children.size()) + " children";
    }
    if (!ok) {
      check(false, "random lifts: " + why + "\n  " + where + "\n" + log());
      return;
    }
    checks++;
  }
}

int main(int argc, char **argv) {
  int seeds = argc > 1 ? std::atoi(argv[1]) : 2000;
  testMoveRemoveFirst();
  testMoveInsertFirst();
  testMoveWithNewChildren();
  testLiftAndLand();
  testLiftedViewRemoved();
  testLiftedViewDeletedWithParent();
  testOverlayCreatedInTheSameTransaction();
  testRequestsAreAsks();
  testLiftMounted();
  testKeep();
  testKeepFromLiveParent();
  testKeepUnderLifted();
  for (int s = 0; s < seeds && failures < 3; s++) randomMoves(static_cast<unsigned>(s));
  for (int s = 0; s < seeds && failures < 6; s++) randomLifts(static_cast<unsigned>(s));
  std::printf("%d checks, %d failures\n", checks, failures);
  return failures == 0 ? 0 : 1;
}
