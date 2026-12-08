import { useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { useAuth } from "../auth/useAuth";
import Logo from "./Logo";
import { ButtonLink } from "./Button";

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-full px-4 py-2 text-[0.95rem] font-semibold transition hover:bg-bottle/8 ${isActive ? "bg-bottle/8" : ""}`;

export default function Layout() {
  const { token, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const [lastPath, setLastPath] = useState(location.pathname);
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname);
    setOpen(false);
  }

  const links = (
    <>
      <NavLink to="/send" className={linkClass}>
        Send a gift
      </NavLink>
      {token ? (
        <>
          <NavLink to="/dashboard" className={linkClass}>
            My gifts
          </NavLink>
          <button type="button" onClick={logout} className="rounded-full px-4 py-2 text-[0.95rem] font-semibold transition hover:bg-bottle/8">
            Log out
          </button>
        </>
      ) : (
        <NavLink to="/login" className={linkClass}>
          Log in
        </NavLink>
      )}
    </>
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 px-4 pt-3 sm:px-6">
        <div className="mx-auto max-w-6xl rounded-full border border-bottle/10 bg-white/85 px-4 py-2.5 shadow-[0_8px_30px_-12px_rgb(11_61_51/0.25)] backdrop-blur sm:px-6">
          <div className="flex items-center justify-between">
            <Link to="/" aria-label="2kay home">
              <Logo />
            </Link>
            <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
              {links}
              {!token && (
                <ButtonLink to="/signup" size="md" className="ml-2">
                  Create account
                </ButtonLink>
              )}
            </nav>
            <button type="button" className="grid size-10 place-items-center rounded-full hover:bg-bottle/8 md:hidden" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? "Close menu" : "Open menu"}>
              {open ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
          {open && (
            <nav className="mt-3 flex flex-col gap-1 border-t border-bottle/10 pt-3 md:hidden" aria-label="Main">
              {links}
              {!token && (
                <ButtonLink to="/signup" full className="mt-2">
                  Create account
                </ButtonLink>
              )}
            </nav>
          )}
        </div>
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="mt-24 bg-bottle text-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-12 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-sm">
            <Logo tone="green" className="text-white" />
            <p className="mt-4 text-white/70">Send a gift in your own currency. They get naira they can cash out.</p>
          </div>
          <div className="flex flex-col gap-2 text-white/80">
            <Link to="/send" className="hover:text-pay">Send a gift</Link>
            <Link to="/claim" className="hover:text-pay">Claim a gift</Link>
                        <Link to="/share" className="hover:text-pay">Get a gift link</Link>
            <Link to="/login" className="hover:text-pay">Log in</Link>
          </div>
        </div>
        <p className="border-t border-white/10 px-6 py-5 text-center text-sm text-white/55">Built for the Kora hackathon. Payments by Kora.</p>
      </footer>
    </div>
  );
}