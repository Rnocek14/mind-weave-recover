import { Link } from "react-router-dom";

// Optional local build artifact. Keep the tablet outside the main app's auth and storage.
const files = import.meta.glob<string>("../../communities/Communities-Preview.html", {
  query: "?raw", import: "default", eager: true,
});
export default function CommunitiesPreview() {
  const html = Object.values(files)[0];
  return (
    <main className="min-h-dvh bg-background">
      <nav className="mx-auto flex max-w-5xl items-center justify-between p-3">
        <Link to="/admin">Back to admin</Link>
        <span>Communities · Fictional residents only</span>
      </nav>
      {html ? (
        <iframe title="Communities staff and tablet preview" sandbox="allow-scripts"
          allow="microphone 'none'; camera 'none'" referrerPolicy="no-referrer"
          className="w-full border-0" style={{ height: "calc(100dvh - 64px)" }}
          srcDoc={html} />
      ) : <p className="p-6">Build the local Communities preview before opening this page.</p>}
    </main>
  );
}
