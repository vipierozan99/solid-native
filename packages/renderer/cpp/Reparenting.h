#pragma once

#include <jsi/jsi.h>
#include <react/renderer/mounting/MountingOverrideDelegate.h>

#include <cstdint>
#include <mutex>

namespace facebook::react {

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
 * `keepMovedViews` rewrites those mutations into a move of the existing views:
 *   - Drops the Delete and the Create of every tag that has both, and mounts an Update from its
 *     old view to its new one in place of the Create (props, state, layout).
 *   - Keeps the Remove from the old parent and the Insert into the new one. Where the Insert
 *     comes first (the new parent's part of the tree was diffed first), it moves the old
 *     parent's Removes ahead of it. Each parent's Removes come before its Inserts and use the
 *     indices from before the transaction, so they stay valid when moved together.
 *   - Drops the Removes and Inserts under a moved view whose children didn't change: they stay
 *     where they are.
 */
struct ReparentStats {
  uint64_t transactions = 0; // transactions with at least one move
  uint64_t moved = 0; // views kept across a Delete + Create
  uint64_t hoisted = 0; // Removes moved ahead of an Insert
  uint64_t keptChildren = 0; // Remove + Insert pairs dropped under a moved view
  uint64_t warnings = 0; // Removes hoisted after an Insert into the same parent ran (should be 0)
};

ShadowViewMutationList keepMovedViews(ShadowViewMutationList mutations, ReparentStats *stats = nullptr);

class ReparentingDelegate : public MountingOverrideDelegate {
 public:
  bool shouldOverridePullTransaction() const override;
  std::optional<MountingTransaction> pullTransaction(
      SurfaceId surfaceId,
      MountingTransaction::Number number,
      const TransactionTelemetry &telemetry,
      ShadowViewMutationList mutations) const override;

  ReparentStats stats() const;

  /**
   * Registers the delegate on the runtime's surfaces, running and future, once per
   * UIManagerBinding. It has to be the first delegate on each surface, so the others see the
   * moves; the renderer registers it before it renders anything.
   */
  static void registerWith(jsi::Runtime &rt);

 private:
  mutable std::mutex mutex_;
  mutable ReparentStats stats_;
};

} // namespace facebook::react
