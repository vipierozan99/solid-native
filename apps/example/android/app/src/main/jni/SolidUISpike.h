#pragma once

#include <ReactCommon/TurboModule.h>

namespace facebook::react {

/** M3 spike: UI-thread props through RN's AnimationBackend (see SolidUISpike.cpp). */
class SolidUISpike : public TurboModule {
 public:
  static constexpr const char *kModuleName = "SolidUISpike";
  explicit SolidUISpike(std::shared_ptr<CallInvoker> jsInvoker);
};

} // namespace facebook::react
