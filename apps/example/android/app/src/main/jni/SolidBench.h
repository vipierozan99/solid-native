#pragma once

#include <ReactCommon/TurboModule.h>

namespace facebook::react {

/** Benchmark-only: installs `globalThis.__solidBench` (see SolidBench.cpp). */
class SolidBench : public TurboModule {
 public:
  static constexpr const char* kModuleName = "SolidBench";
  explicit SolidBench(std::shared_ptr<CallInvoker> jsInvoker);
};

} // namespace facebook::react
