/**
 * A Metro polyfill: runs each module's top-level code outside any Solid owner
 * (docs/dx.md, "Owners").
 *
 * With inline requires, a module runs the first time one of its exports is used, often while a
 * component renders, under that component's owner. Wrapping every factory at `__d` (Metro's
 * define) hands it to `__solidNativeRunModule`, which @vipierozan99/solid-native-renderer's setup installs:
 * it runs the factory with no owner. Until setup has run, factories run as they are.
 */
(function wrapDefine() {
  var prefix = typeof __METRO_GLOBAL_PREFIX__ !== 'undefined' ? __METRO_GLOBAL_PREFIX__ : '';
  var key = prefix + '__d';
  var define = global[key];
  if (typeof define !== 'function' || define.__solidNative) return;
  var wrapped = function (factory) {
    var args = Array.prototype.slice.call(arguments);
    args[0] = function () {
      var self = this;
      var factoryArgs = arguments;
      var run = global.__solidNativeRunModule;
      if (!run) return factory.apply(self, factoryArgs);
      return run(function () {
        return factory.apply(self, factoryArgs);
      });
    };
    return define.apply(this, args);
  };
  wrapped.__solidNative = true;
  global[key] = wrapped;
})();
