#pragma once

#include <ReactCommon/TurboModule.h>

namespace facebook::react {

/** Layout-transition spike: a MountingOverrideDelegate that animates frames (see SolidLayoutSpike.cpp). */
class SolidLayoutSpike : public TurboModule {
 public:
  static constexpr const char *kModuleName = "SolidLayoutSpike";
  explicit SolidLayoutSpike(std::shared_ptr<CallInvoker> jsInvoker);
};

} // namespace facebook::react
