/** Shown at once while a page streams in. */
export default function Loading() {
  return (
    <div className="stack" aria-busy="true" aria-label="Loading">
      <div className="muted-box" style={{ height: 64, width: "40%" }} />
      <div className="muted-box" style={{ height: 180 }} />
      <div className="muted-box" style={{ height: 180 }} />
    </div>
  );
}
