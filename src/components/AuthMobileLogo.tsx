import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * Sign-in and sign-up hide their brand panel on phones, which left the form
 * with no logo and no way home. This shows the page's logo, linking to the
 * home page, above the form on phones only.
 */
export default function AuthMobileLogo({ children }: { children: ReactNode }) {
  return (
    <>
      <style>{`
        .auth-mobile-logo { display: none; }
        @media (max-width: 768px) { .auth-mobile-logo { display: inline-block; margin-bottom: 28px; } }
      `}</style>
      <Link href="/" className="auth-mobile-logo" aria-label="OOH Platform home">{children}</Link>
    </>
  );
}
