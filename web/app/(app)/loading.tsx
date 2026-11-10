/** Shown the moment a tab is tapped, while the server builds the page (the jobs page takes a second on a phone). */
export default function Loading() {
  return (
    <div className="page-loading" role="status" aria-label="Loading">
      <div className="skeleton skeleton-title" />
      <div className="skeleton skeleton-line" />
      <div className="skeleton skeleton-block" />
      <div className="skeleton skeleton-block" />
      <div className="skeleton skeleton-block" />
    </div>
  );
}
