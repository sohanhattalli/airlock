/** Renders the placeholder Home screen with the product name and promise. */
export function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-4 px-6">
      <h1 className="text-4xl font-semibold tracking-tight">Airlock</h1>
      <p className="text-lg text-slate-600">
        Understand a contract before you sign it, without it leaving your device.
      </p>
    </main>
  );
}
