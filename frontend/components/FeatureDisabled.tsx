import Link from "next/link";

/** Shown when an AI feature is reached by direct URL while AI is disabled (trial mode). */
export default function FeatureDisabled({ name }: { name: string }) {
  return (
    <div className="max-w-md mx-auto text-center py-20">
      <div className="text-4xl mb-4">🔒</div>
      <h2 className="text-2xl font-serif font-semibold text-ink mb-2">{name} is turned off</h2>
      <p className="text-sm text-muted mb-6">
        This feature is turned off for now. It can be switched on later from the app configuration.
      </p>
      <Link href="/" className="text-sm bg-primary text-onPrimary px-4 py-2.5 rounded-lg hover:bg-primaryDark">
        Back to dashboard
      </Link>
    </div>
  );
}
