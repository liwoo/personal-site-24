/**
 * Google's required attribution for reCAPTCHA. The floating badge is hidden
 * site-wide (`.grecaptcha-badge` in tailwind.css), so every form that runs
 * reCAPTCHA must render this. Keep the wording as Google specifies it.
 */
export function RecaptchaNotice({ className = '' }: { className?: string }) {
  return (
    <p className={`text-[0.65rem] leading-snug text-muted ${className}`}>
      This site is protected by reCAPTCHA and the Google{' '}
      <a
        href="https://policies.google.com/privacy"
        target="_blank"
        rel="noopener noreferrer"
        className="underline underline-offset-2 hover:text-primary focus-visible:text-primary"
      >
        Privacy Policy
      </a>{' '}
      and{' '}
      <a
        href="https://policies.google.com/terms"
        target="_blank"
        rel="noopener noreferrer"
        className="underline underline-offset-2 hover:text-primary focus-visible:text-primary"
      >
        Terms of Service
      </a>{' '}
      apply.
    </p>
  );
}
