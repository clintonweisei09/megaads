import { LogIn, ShieldCheck, X } from 'lucide-react';

interface LoginModalProps {
  onSignInWithGoogle: () => Promise<void>;
  onClose: () => void;
}

export function LoginModal({ onSignInWithGoogle, onClose }: LoginModalProps) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-modal-title"
        className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="relative bg-gradient-to-b from-[#FFFDF7] to-[#F3F7FC] dark:from-slate-800 dark:to-slate-900 p-5 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close login modal"
            className="absolute top-3 right-3 p-1.5 text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white dark:hover:bg-slate-800 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={`${import.meta.env.BASE_URL}assets/aistudio/image_13594f86.png`}
            alt="MegaPersonals Automation Banner"
            className="w-full max-h-40 object-contain mx-auto rounded-lg"
          />
        </div>

        <div className="p-6 space-y-4 text-center">
          <div>
            <h2 id="login-modal-title" className="font-display font-bold text-xl text-slate-900 dark:text-white">
              MegaPersonals Automation Login
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Sign in with Google to save encrypted accounts, unlimited workspace tokens, and browser sessions to Cloud Firestore.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void onSignInWithGoogle()}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold rounded-xl shadow-sm transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            Sign in with Google
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors"
          >
            Continue in Local Workspace
          </button>

          <div className="pt-2 flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>AES-256-GCM encrypted credential storage &amp; isolated sessions</span>
          </div>
        </div>
      </div>
    </div>
  );
}
