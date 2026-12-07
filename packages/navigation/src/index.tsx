/**
 * @solid-native/navigation: a native stack and native bottom tabs on react-native-screens, and
 * deep links for both (docs/navigation.md).
 */
export {
  Stack,
  useNavigation,
  type HeaderItemProps,
  type SearchBarHandle,
  type SearchBarOptions,
  type Navigation,
  type InitialRoute,
  type Presentation,
  type RouteArgs,
  type Routes,
  type ScreenDefinition,
  type ScreenOptions,
  type ScreenProps,
  type StackAnimation,
  type StackProps,
} from "./stack";
export { Tabs, useTabs, type TabDefinition, type TabIcon, type TabOptions, type TabRoutes, type TabsNavigation, type TabsProps } from "./tabs";
export { matchPath, type LinkingConfig, type LinkMatch, type RoutePath } from "./linking";
