import { Component, type ReactNode } from "react";

/** Keeps a crash, or a page file replaced by a new release, from leaving a blank screen. */
export default class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main role="alert" className="mx-auto max-w-md p-8">
        <h1>This page did not load</h1>
        <p className="my-4">Reload to try again. Drafts and changes waiting to sync stay on this device.</p>
        <button type="button" className="rounded-md bg-accent px-4 py-2 text-on-accent" onClick={() => location.reload()}>Reload</button>
      </main>
    );
  }
}
