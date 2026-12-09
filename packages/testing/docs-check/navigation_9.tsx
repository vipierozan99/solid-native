// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { Stack, useNavigation } from "@vipierozan99/solid-native-navigation";

type Routes = { inbox: undefined; message: { id: number } };

<Stack<Routes>
  initial="inbox"
  screenOptions={{ headerStyle: { backgroundColor: "#2c4f7c" }, headerTintColor: "white" }}
  screens={{
    inbox: { component: Inbox, options: { title: "Inbox" } },
    message: { component: Message, options: ({ id }) => ({ title: `Message ${id}` }) },
  }}
/>;

function Message(props: { params: { id: number } }) {
  const nav = useNavigation<Routes>();
  // nav.push("message", { id: 2 }), nav.navigate(…), nav.goBack(), nav.pop(), nav.popToTop(),
  // nav.replace(…), nav.setOptions({ title }), nav.setParams({ id: 3 }), nav.canGoBack(),
  // nav.isFocused(), nav.routes()
}

export {};
