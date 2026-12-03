import { passwordStrength } from '../lib/passwordStrength';

const LABELS = ['', 'Weak', 'Fair', 'Good', 'Strong'];
const COLORS = ['', 'bg-red-500', 'bg-orange-400', 'bg-blue-500', 'bg-green-600'];

/** Four-segment meter under a new-password field (mock 10). */
export function PasswordStrength({ password }: { password: string }) {
  const strength = password ? passwordStrength(password) : 0;
  return (
    <div className="mt-1.5 flex items-center gap-2" aria-live="polite">
      <div className="grid flex-1 grid-cols-4 gap-1" aria-hidden="true">
        {[1, 2, 3, 4].map((segment) => (
          <span
            key={segment}
            className={`h-1 rounded-full ${segment <= strength ? COLORS[strength] : 'bg-gray-200'}`}
          />
        ))}
      </div>
      <span className="w-14 text-right text-xs text-gray-600">
        {strength ? <span className="sr-only">Password strength: </span> : null}
        {LABELS[strength]}
      </span>
    </div>
  );
}
