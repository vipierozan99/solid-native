// Benchmark-only C++ module: variants of Fabric's `createNode` binding, to measure what a
// C++ binding (M2) could save on creating nodes. See docs/benchmark.md, "Props from C++".
//
// JS calls `nativeModuleProxy.SolidBench.install()`, which defines `globalThis.__solidBench`:
//
//   createNodeJsi(tag, name, rootTag, props, handle)      Fabric's binding, copied (control)
//   createNodeDynamic(tag, name, rootTag, props, handle)  props read once into folly::dynamic
//   createNodeKept(tag, name, rootTag, props, handle)     same, node kept in C++, nothing returned
//   createBatch(ops, length, strings, handles, rootTag)   creates and appends from an op buffer
//   release()                                             drops nodes kept by the two above
#include "SolidBench.h"

#include <jsi/JSIDynamic.h>
#include <react/renderer/core/InstanceHandle.h>
#include <react/renderer/core/RawProps.h>
#include <react/renderer/uimanager/UIManager.h>
#include <react/renderer/uimanager/UIManagerBinding.h>
#include <react/renderer/uimanager/primitives.h>

namespace facebook::react {

namespace {

// Nodes created by createNodeKept/createBatch, so freeing them isn't timed with creating them.
std::vector<std::shared_ptr<const ShadowNode>> kept;

enum Op : int32_t { Create = 1, Append = 2 };
enum Kind : int32_t { Int = 0, String = 1 };

UIManager& uiManager(jsi::Runtime& rt) {
  return UIManagerBinding::getBinding(rt)->getUIManager();
}

std::shared_ptr<const ShadowNode> create(jsi::Runtime& rt, const jsi::Value* args, RawProps props) {
  auto tag = static_cast<Tag>(args[0].asNumber());
  auto handle = std::make_shared<const InstanceHandle>(rt, args[4], tag);
  return uiManager(rt).createNode(
      tag,
      args[1].getString(rt).utf8(rt),
      static_cast<SurfaceId>(args[2].asNumber()),
      std::move(props),
      std::move(handle));
}

using Body = jsi::Value (*)(jsi::Runtime&, const jsi::Value*, size_t);

void define(jsi::Runtime& rt, jsi::Object& target, const char* name, unsigned params, Body body) {
  target.setProperty(
      rt,
      name,
      jsi::Function::createFromHostFunction(
          rt,
          jsi::PropNameID::forAscii(rt, name),
          params,
          [body](jsi::Runtime& rt, const jsi::Value&, const jsi::Value* args, size_t count) {
            return body(rt, args, count);
          }));
}

jsi::Value createNodeJsi(jsi::Runtime& rt, const jsi::Value* args, size_t) {
  return valueFromShadowNode(rt, create(rt, args, RawProps(rt, args[3])), true);
}

jsi::Value createNodeDynamic(jsi::Runtime& rt, const jsi::Value* args, size_t) {
  return valueFromShadowNode(rt, create(rt, args, RawProps(jsi::dynamicFromValue(rt, args[3]))), true);
}

jsi::Value createNodeKept(jsi::Runtime& rt, const jsi::Value* args, size_t) {
  kept.push_back(create(rt, args, RawProps(jsi::dynamicFromValue(rt, args[3]))));
  return jsi::Value::undefined();
}

/**
 * ops (an ArrayBuffer of int32), in order:
 *   Create: 1, tag, name (string index), handle (index), prop count, then per prop:
 *           key (string index), kind (0 int, 1 string index), value
 *   Append: 2, parent, child (indices of nodes created by this batch, in creation order)
 * Returns how many nodes it created.
 */
jsi::Value createBatch(jsi::Runtime& rt, const jsi::Value* args, size_t) {
  auto buffer = args[0].getObject(rt).getArrayBuffer(rt);
  auto ops = reinterpret_cast<const int32_t*>(buffer.data(rt));
  auto length = static_cast<size_t>(args[1].asNumber());
  auto stringsArray = args[2].getObject(rt).getArray(rt);
  auto handles = args[3].getObject(rt).getArray(rt);
  auto surfaceId = static_cast<SurfaceId>(args[4].asNumber());

  std::vector<std::string> strings;
  auto stringCount = stringsArray.size(rt);
  strings.reserve(stringCount);
  for (size_t i = 0; i < stringCount; i++) {
    strings.push_back(stringsArray.getValueAtIndex(rt, i).getString(rt).utf8(rt));
  }

  auto& manager = uiManager(rt);
  auto first = kept.size();
  for (size_t i = 0; i < length;) {
    switch (ops[i]) {
      case Create: {
        auto tag = static_cast<Tag>(ops[i + 1]);
        const auto& name = strings[ops[i + 2]];
        auto handle = std::make_shared<const InstanceHandle>(rt, handles.getValueAtIndex(rt, ops[i + 3]), tag);
        auto propCount = ops[i + 4];
        i += 5;
        folly::dynamic props = folly::dynamic::object();
        for (int32_t p = 0; p < propCount; p++, i += 3) {
          const auto& key = strings[ops[i]];
          if (ops[i + 1] == String) {
            props[key] = strings[ops[i + 2]];
          } else {
            props[key] = ops[i + 2];
          }
        }
        kept.push_back(manager.createNode(tag, name, surfaceId, RawProps(std::move(props)), std::move(handle)));
        break;
      }
      case Append:
        manager.appendChild(kept[first + ops[i + 1]], kept[first + ops[i + 2]]);
        i += 3;
        break;
      default:
        throw jsi::JSError(rt, "createBatch: unknown op");
    }
  }
  return static_cast<double>(kept.size() - first);
}

jsi::Value release(jsi::Runtime&, const jsi::Value*, size_t) {
  kept.clear();
  return jsi::Value::undefined();
}

jsi::Value install(jsi::Runtime& rt, TurboModule&, const jsi::Value*, size_t) {
  jsi::Object bench(rt);
  define(rt, bench, "createNodeJsi", 5, createNodeJsi);
  define(rt, bench, "createNodeDynamic", 5, createNodeDynamic);
  define(rt, bench, "createNodeKept", 5, createNodeKept);
  define(rt, bench, "createBatch", 5, createBatch);
  define(rt, bench, "release", 0, release);
  rt.global().setProperty(rt, "__solidBench", std::move(bench));
  return jsi::Value::undefined();
}

} // namespace

SolidBench::SolidBench(std::shared_ptr<CallInvoker> jsInvoker) : TurboModule(kModuleName, std::move(jsInvoker)) {
  methodMap_["install"] = MethodMetadata{0, install};
}

} // namespace facebook::react
