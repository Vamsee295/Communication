import { GhostMark } from "@/components/app-shell";

/**
 * The ghost shown while the app starts. If that drags on, CSS reveals a way out: it has to work
 * when none of our scripts load, so no state or timers here.
 */
export function BootScreen({ id }: { id?: string }) {
  return (
    <div id={id} className="boot-screen">
      <GhostMark />
      <div className="boot-help">
        <p>This is taking longer than usual.</p>
        <a href="">Reload</a>
      </div>
    </div>
  );
}
