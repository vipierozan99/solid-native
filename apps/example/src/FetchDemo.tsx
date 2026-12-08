import { action, createMemo, createOptimistic, createSignal, Errored, flush, For, isPending, latest, Loading, refresh, Show } from "solid-js";
import { ScrollView, Text, TextInput, View } from "@vipierozan99/solid-native-core";
import { Button, Row, Section, styles, useScreenTop } from "./App";

/** A public test API: real requests, with `delay` to make waits visible and `/http/<status>` to fail. */
const API = "https://dummyjson.com";

async function getJSON<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API}${path}`, init);
  if (!response.ok) throw new Error(`${init?.method ?? "GET"} ${path.split("?")[0]} failed: HTTP ${response.status}`);
  return (await response.json()) as T;
}

/**
 * Data from the network with Solid 2's async primitives: an async memo is the request, and
 * the UI says how to wait (`Loading`, `isPending`, `latest`), fail (`Errored`) and guess
 * (`action`, `createOptimistic`). Every request is in DevTools' Network tab.
 */
export function FetchDemo() {
  const top = useScreenTop();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: "#f6f7f9" }} contentContainerStyle={{ paddingTop: top, paddingHorizontal: 16, paddingBottom: 80 }}>
      <Text style={styles.title}>Fetch</Text>
      <Search />
      <Quote />
      <Likes />
    </ScrollView>
  );
}

type Product = { id: number; title: string; price: number };

/**
 * Search as you type. The memo re-fetches when the query changes; while the new answer is out,
 * the old results stay (dimmed) instead of a spinner, and `latest(query)` shows what's being
 * searched. A newer query supersedes an older one: only the last answer lands.
 */
function Search() {
  const [query, setQuery] = createSignal("phone");
  const results = createMemo(() =>
    getJSON<{ products: Product[]; total: number }>(`/products/search?q=${encodeURIComponent(query())}&limit=5&select=title,price&delay=600`),
  );
  return (
    <Section title="Search: async memo, isPending, latest">
      {/* Uncontrolled: native owns the text, so a held frame never writes an older query back. */}
      <TextInput testID="search" defaultValue="phone" placeholder="Search products" onChangeText={setQuery} style={input} />
      {/* The first load shows the fallback; later ones keep the old results while pending. */}
      <Loading fallback={<Text style={styles.muted}>Loading products…</Text>}>
        <Text testID="search-status" style={[styles.muted, { marginVertical: 6 }]}>
          {isPending(results) ? `Searching for “${latest(query)}”…` : `${results().total} results for “${query()}”`}
        </Text>
        <View style={{ gap: 4, opacity: isPending(results) ? 0.4 : 1 }}>
          <For each={results().products} fallback={<Text style={styles.muted}>No products</Text>}>
            {(product) => (
              <View style={[styles.item, { flexDirection: "row", justifyContent: "space-between" }]}>
                <Text numberOfLines={1} style={{ flex: 1, color: "#111" }}>
                  {product.title}
                </Text>
                <Text style={styles.muted}>${product.price}</Text>
              </View>
            )}
          </For>
        </View>
      </Loading>
    </Section>
  );
}

type QuoteData = { quote: string; author: string };

/**
 * Errors: a failed request throws out of the memo to the nearest `Errored`, whose fallback gets
 * the error and a reset that re-runs it. `refresh` re-asks without a fallback.
 */
function Quote() {
  const [failing, setFailing] = createSignal(false);
  const quote = createMemo(() => getJSON<QuoteData>(failing() ? "/http/503/Service%20unavailable?delay=400" : "/quotes/random?delay=400"));
  return (
    <Section title="Errors: Errored, reset, refresh">
      <Errored
        fallback={(error, reset) => (
          <View style={{ gap: 8 }}>
            <Text testID="quote-error" style={{ color: "#b00020" }}>
              {String(error())}
            </Text>
            <Row>
              <Button
                testID="quote-retry"
                label="Retry"
                onPress={() => {
                  setFailing(false);
                  reset();
                }}
              />
            </Row>
          </View>
        )}
      >
        <Loading fallback={<Text style={styles.muted}>Loading a quote…</Text>}>
          <Text testID="quote" style={{ color: "#111", fontSize: 16, opacity: isPending(quote) ? 0.4 : 1 }}>
            “{quote().quote}”
          </Text>
          <Text style={[styles.muted, { marginTop: 4 }]}>— {quote().author}</Text>
        </Loading>
      </Errored>
      <Row>
        <Button testID="quote-next" label="Another" onPress={() => refresh(quote)} />
        <Button testID="quote-fail" label="Make it fail" onPress={() => setFailing(true)} />
      </Row>
    </Section>
  );
}

/**
 * An optimistic write: the like shows at once, the request goes out, and the count either
 * becomes true (the action writes the new truth) or reverts by itself when the request fails.
 * The action's writes land together, when it ends.
 */
function Likes() {
  const post = createMemo(() => getJSON<{ id: number; title: string; reactions: { likes: number } }>("/posts/1?select=title,reactions&delay=300"));
  // The server doesn't keep writes, so ours are counted here: the truth is its count plus ours.
  const [mine, setMine] = createSignal(0);
  const [likes, setLikes] = createOptimistic(() => post().reactions.likes + mine());
  const [failWrites, setFailWrites] = createSignal(false);
  const [saving, setSaving] = createSignal(0);
  const [message, setMessage] = createSignal("");

  const like = action(function* () {
    setLikes(likes() + 1); // the guess, shown now
    yield getJSON(failWrites() ? "/http/500/Could%20not%20save?delay=1200" : "/posts/1?delay=1200", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reactions: { likes: likes() } }),
    });
    setMine(mine() + 1); // the truth; the guess gives way to it
  });

  const onLike = () => {
    setSaving(saving() + 1);
    setMessage("");
    // Show these now: written in the same task the action starts in, they'd wait for it.
    flush();
    like()
      .then(() => setMessage("Saved"))
      .catch((error: Error) => {
        console.warn("Like failed, reverted:", error.message);
        setMessage(`${error.message}: reverted`);
      })
      .finally(() => setSaving(saving() - 1));
  };

  return (
    <Section title="Optimistic: action, createOptimistic">
      <Loading fallback={<Text style={styles.muted}>Loading the post…</Text>}>
        <Text numberOfLines={2} style={{ color: "#111", marginBottom: 6 }}>
          {post().title}
        </Text>
        <Text testID="likes" style={styles.big}>
          ♥ {likes()}
        </Text>
      </Loading>
      <Text testID="likes-status" style={[styles.muted, { marginBottom: 8 }]}>
        {saving() > 0 ? `Saving ${saving()}…` : message() || "Tap like; the count moves before the server answers"}
      </Text>
      <Row>
        <Button testID="like" label="Like" onPress={onLike} />
        <Button testID="fail-writes" label={failWrites() ? "Writes fail: on" : "Writes fail: off"} onPress={() => setFailWrites(!failWrites())} />
      </Row>
      <Show when={failWrites()}>
        <Text style={[styles.muted, { marginTop: 8 }]}>The server will answer 500: watch the count go up, then back.</Text>
      </Show>
    </Section>
  );
}

const input = {
  borderWidth: 1,
  borderColor: "#cbd5e0",
  borderRadius: 8,
  paddingHorizontal: 12,
  height: 44,
  fontSize: 16,
  color: "#111",
  backgroundColor: "white",
};
