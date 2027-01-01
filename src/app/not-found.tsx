import { ButtonLink } from "@/components/ui";

/** Next's built-in 404 styles itself inline, which the content policy blocks. */
export default function NotFound() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-semibold">Page not found</h1>
      <div className="mt-6">
        <ButtonLink href="/">Back to the site</ButtonLink>
      </div>
    </main>
  );
}
