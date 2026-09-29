"use client";
import { useEffect, useRef, useState } from "react";
const emptyDraft = () => ({
  title: "",
  date: new Date().toISOString().slice(0, 10),
  locale: "en-US",
  rootLabel: "",
  categories: Array.from({ length: 4 }, () => ({
    label: "",
    hint: "",
    members: ["", "", "", ""],
  })),
});
const freshEditor = () => ({
  id: null,
  version: null,
  publishedAt: null,
  isPublished: false,
  draft: emptyDraft(),
});
function download(value) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "glob-puzzle-draft.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
export default function PuzzleStudio() {
  const [credential, setCredential] = useState(""),
    [token, setToken] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [query, setQuery] = useState(""),
    [status, setStatus] = useState("all"),
    [page, setPage] = useState(1),
    [reload, setReload] = useState(0),
    [listing, setListing] = useState({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    }),
    [listError, setListError] = useState(""),
    [loading, setLoading] = useState(false);
  const [editor, setEditor] = useState(null),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  useEffect(() => {
    const warn = (event) => {
      if (dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      setListError("");
      fetch(
        "/api/studio/puzzles?" +
          new URLSearchParams({ q: query, status, page: String(page) }),
        {
          headers: { Authorization: "Bearer " + token },
          signal: controller.signal,
          cache: "no-store",
        },
      )
        .then(async (response) => {
          const body = await response.json();
          if (!response.ok)
            throw new Error(body.error || "Puzzle list failed.");
          return body;
        })
        .then((value) => {
          if (!controller.signal.aborted) setListing(value);
        })
        .catch((e) => {
          if (e.name !== "AbortError") setListError(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [token, query, status, page, reload]);
  async function request(path, method = "GET", body) {
    const response = await fetch("/api/studio/puzzles" + path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    let value;
    try {
      value = await response.json();
    } catch {
      throw new Error(
        "The server returned an unreadable response. Keep your draft and reload the list before retrying.",
      );
    }
    if (!response.ok) throw new Error(value.error || "Request failed.");
    return value;
  }
  async function run(work) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (e) {
      setError(e.message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function mayDiscard() {
    return (
      !dirty ||
      confirm(
        "Discard the current unsaved puzzle draft? Export it first if you want to keep it.",
      )
    );
  }
  function adopt(value) {
    setEditor(value);
    setDirty(false);
  }
  function change(next) {
    setEditor({ ...editor, draft: next });
    setDirty(true);
  }
  function category(index, next) {
    change({
      ...editor.draft,
      categories: editor.draft.categories.map((c, i) =>
        i === index ? next : c,
      ),
    });
  }
  const frozen = !!(editor?.publishedAt || editor?.isPublished);
  async function save(event) {
    event.preventDefault();
    await run(async () => {
      const value = editor.id
        ? await request("/" + editor.id, "PUT", {
            version: editor.version,
            draft: editor.draft,
          })
        : await request("", "POST", editor.draft);
      adopt(value);
      setNotice("Puzzle saved at version " + value.version + ".");
      setReload((v) => v + 1);
    });
  }
  if (!token)
    return (
      <section className="studio-panel">
        <h2>Open the authoring workspace</h2>
        <p>
          Enter the generated author token from your local server configuration.
          It stays in memory and is cleared when you reload or sign out.
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const response = await fetch("/api/studio/puzzles", {
                headers: { Authorization: "Bearer " + credential },
                cache: "no-store",
              });
              const value = await response.json();
              if (!response.ok)
                throw new Error(value.error || "Could not open workspace.");
              setListing(value);
              setToken(credential);
              setCredential("");
            });
          }}
        >
          <label>
            Author token
            <input
              type="password"
              required
              minLength={32}
              maxLength={512}
              autoComplete="off"
              value={credential}
              onChange={(e) => setCredential(e.target.value)}
            />
          </label>
          <button disabled={busy}>Open workspace</button>
        </form>
        {error && (
          <p role="alert" className="studio-error">
            {error}
          </p>
        )}
      </section>
    );
  return (
    <>
      <div className="studio-actions">
        <button
          disabled={busy}
          onClick={() => {
            if (mayDiscard()) {
              setEditor(freshEditor());
              setDirty(true);
              setError("");
            }
          }}
        >
          New puzzle
        </button>
        <button
          disabled={busy}
          onClick={() => {
            if (mayDiscard()) {
              setToken("");
              setCredential("");
              setEditor(null);
              setDirty(false);
              setListing({ items: [], total: 0, page: 1, pageSize: 20 });
              setError("");
              setNotice("");
            }
          }}
        >
          Sign out
        </button>
      </div>
      {error && (
        <p role="alert" className="studio-error">
          {error} Your draft remains available. For an uncertain create
          response, reload the list before retrying.
        </p>
      )}
      {notice && (
        <p role="status" className="studio-success">
          {notice}
        </p>
      )}
      <div className="studio-grid">
        <section className="studio-panel">
          <h2>Puzzle library</h2>
          <label>
            Search titles
            <input
              maxLength={120}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label>
            Publication state
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              {["all", "draft", "published", "archived"].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          {loading && <p role="status">Loading library…</p>}
          {listError && (
            <p role="alert" className="studio-error">
              {listError}
            </p>
          )}
          <button
            disabled={busy || loading}
            onClick={() => setReload((v) => v + 1)}
          >
            Reload library
          </button>
          <p>
            {listing.total} puzzles · page {listing.page} of{" "}
            {Math.max(1, Math.ceil(listing.total / 20))}
          </p>
          <div className="puzzle-list">
            {listing.items.map((item) => (
              <article key={item.id}>
                <h3>{item.title}</h3>
                <p>
                  {item.date.slice(0, 10)} · {item.locale} · {item.state} · v
                  {item.version}
                </p>
                <button
                  disabled={busy}
                  onClick={() => {
                    if (mayDiscard())
                      void run(async () => adopt(await request("/" + item.id)));
                  }}
                >
                  Open {item.title}
                </button>
              </article>
            ))}
          </div>
          {!listing.items.length && !loading && (
            <p>No matching puzzles. Create a draft to begin.</p>
          )}
          <div className="studio-actions">
            <button
              disabled={page <= 1 || loading}
              onClick={() => setPage((v) => v - 1)}
            >
              Previous page
            </button>
            <button
              disabled={page * 20 >= listing.total || loading}
              onClick={() => setPage((v) => v + 1)}
            >
              Next page
            </button>
          </div>
        </section>
        <section className="studio-panel">
          {!editor ? (
            <>
              <h2>Build a daily edition</h2>
              <p>
                Choose a puzzle or start a draft. A mini puzzle contains four
                categories with four unique words each, all connected by one
                final theme.
              </p>
              <p>
                Publication freezes content so an existing player?s saved board
                remains tied to the same puzzle. Archive removes an edition from
                public play without deleting its history.
              </p>
            </>
          ) : (
            <>
              <h2>
                {editor.id
                  ? editor.draft.title || "Puzzle editor"
                  : "New puzzle"}
              </h2>
              <p>
                {editor.id
                  ? "Saved version " + editor.version
                  : "Unsaved draft"}
                {dirty ? " · unsaved edits" : ""}
              </p>
              {frozen && (
                <p className="studio-warning">
                  This edition has been published. Its words, date and locale
                  are immutable. Create another draft for changes.
                </p>
              )}
              <form onSubmit={save}>
                <fieldset disabled={busy || frozen}>
                  <label>
                    Puzzle title
                    <input
                      required
                      maxLength={120}
                      value={editor.draft.title}
                      onChange={(e) =>
                        change({ ...editor.draft, title: e.target.value })
                      }
                    />
                  </label>
                  <div className="studio-row">
                    <label>
                      Daily date
                      <input
                        type="date"
                        required
                        min="2000-01-01"
                        max="2100-12-31"
                        value={editor.draft.date}
                        onChange={(e) =>
                          change({ ...editor.draft, date: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Puzzle locale
                      <select
                        value={editor.draft.locale}
                        onChange={(e) =>
                          change({ ...editor.draft, locale: e.target.value })
                        }
                      >
                        <option>en-US</option>
                        <option>en-GB</option>
                      </select>
                    </label>
                  </div>
                  <label>
                    Final theme
                    <input
                      required
                      maxLength={80}
                      value={editor.draft.rootLabel}
                      onChange={(e) =>
                        change({ ...editor.draft, rootLabel: e.target.value })
                      }
                    />
                  </label>
                  {editor.draft.categories.map((item, index) => (
                    <section className="category-editor" key={index}>
                      <h3>Category {index + 1}</h3>
                      <label>
                        Category {index + 1} label
                        <input
                          required
                          maxLength={80}
                          value={item.label}
                          onChange={(e) =>
                            category(index, { ...item, label: e.target.value })
                          }
                        />
                      </label>
                      <label>
                        Category {index + 1} hint
                        <input
                          maxLength={16}
                          value={item.hint}
                          onChange={(e) =>
                            category(index, { ...item, hint: e.target.value })
                          }
                        />
                      </label>
                      <div className="studio-row">
                        {item.members.map((member, word) => (
                          <label key={word}>
                            Category {index + 1} word {word + 1}
                            <input
                              required
                              maxLength={60}
                              value={member}
                              onChange={(e) =>
                                category(index, {
                                  ...item,
                                  members: item.members.map((m, i) =>
                                    i === word ? e.target.value : m,
                                  ),
                                })
                              }
                            />
                          </label>
                        ))}
                      </div>
                    </section>
                  ))}
                </fieldset>
                <div className="studio-actions">
                  {!frozen && (
                    <button disabled={busy}>
                      {busy ? "Saving…" : "Save puzzle"}
                    </button>
                  )}
                  <button type="button" onClick={() => download(editor)}>
                    Export editor draft
                  </button>
                  {editor.id && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            "Replace this editor with the currently stored puzzle? Export unsaved work first.",
                          )
                        )
                          void run(async () =>
                            adopt(await request("/" + editor.id)),
                          );
                      }}
                    >
                      Load current puzzle
                    </button>
                  )}
                </div>
              </form>
              {editor.id && (
                <div className="studio-actions">
                  {!dirty && (
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            editor.isPublished
                              ? "Archive this puzzle and remove it from public play?"
                              : "Publish this puzzle? Its words, date and locale will become permanently read-only.",
                          )
                        )
                          void run(async () => {
                            const value = await request(
                              "/" + editor.id + "/publication",
                              "PUT",
                              {
                                version: editor.version,
                                published: !editor.isPublished,
                              },
                            );
                            adopt(value);
                            setNotice(
                              value.isPublished
                                ? "Puzzle published."
                                : "Puzzle archived.",
                            );
                            setReload((v) => v + 1);
                          });
                      }}
                    >
                      {editor.isPublished ? "Archive puzzle" : "Publish puzzle"}
                    </button>
                  )}
                  {!frozen && (
                    <button
                      className="danger"
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            "Delete this never-published draft permanently?",
                          )
                        )
                          void run(async () => {
                            await request("/" + editor.id, "DELETE", {
                              version: editor.version,
                            });
                            setEditor(null);
                            setDirty(false);
                            setNotice("Draft deleted.");
                            setReload((v) => v + 1);
                          });
                      }}
                    >
                      Delete draft
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}
