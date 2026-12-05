#import <Foundation/Foundation.h>
#import <ReactCommon/RCTTurboModule.h>

NS_ASSUME_NONNULL_BEGIN

/**
 * Hands React Native the renderer's C++ module, SolidNative (cpp/SolidNativeModule.h).
 * Codegen's modulesProvider (package.json codegenConfig) maps the module's name to this class.
 */
@interface SolidNativeModuleProvider : NSObject <RCTModuleProvider>
@end

NS_ASSUME_NONNULL_END
