import { useState } from "react";
import type { ComponentType } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Gift, HandCoins, History, KeyRound, LayoutDashboard, Link2, LogIn, LogOut, Menu, Plus, ShieldCheck, Users, Wallet, X } from "lucide-react";
import { useAuth } from "../auth/useAuth";
import Logo from "./Logo";
import { ButtonLink } from "./Button";

interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ size?: number; "aria-hidden"?: boolean }>;
}

const SEND_A_GIFT: NavItem = { to: "/send", label: "Send a gift", icon: Gift };
const SEND_TO_MANY: NavItem = { to: "/send/bulk", label: "Send to many", icon: Users };
const FUNDRAISERS: NavItem = { to: "/fundraisers", label: "Fundraisers", icon: HandCoins };
const GIFT_LINK: NavItem = { to: "/share", label: "Get a gift link", icon: Link2 };
const DASHBOARD: NavItem = { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard };
const WITHDRAW: NavItem = { to: "/withdraw", label: "Withdraw", icon: Wallet };
const HISTORY: NavItem = { to: "/history", label: "Gift history", icon: History };
const CLAIM: NavItem = { to: "/claim", label: "Claim a handle", icon: Plus };
const VERIFY: NavItem = { to: "/verify", label: "Verify identity", icon: ShieldCheck };
const PIN: NavItem = { to: "/pin", label: "Withdrawal PIN", icon: KeyRound };

// Signed in: the links on the bar, the rest in the account menu (laptop) or the Menu sheet (phone)
const BAR: { to: string; label: string }[] = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/send", label: "Send" },
  { to: "/fundraisers", label: "Fundraisers" },
  { to: "/history", label: "History" },
];
const ACCOUNT_MENU: NavItem[] = [DASHBOARD, SEND_TO_MANY, CLAIM, GIFT_LINK, WITHDRAW, VERIFY, PIN];
const SHEET_GROUPS: { title: string; items: NavItem[] }[] = [
  { title: "Send", items: [SEND_A_GIFT, SEND_TO_MANY, FUNDRAISERS, GIFT_LINK] },
  { title: "Your money", items: [DASHBOARD, WITHDRAW, HISTORY, CLAIM] },
  { title: "Account", items: [VERIFY, PIN] },
];
const TABS = [
  { to: "/dashboard", label: "Home" },
  { to: "/send", label: "Send" },
  { to: "/fundraisers", label: "Fundraise" },
  { to: "/history", label: "History" },
];

const GUEST_LINKS: { to: string; label: string }[] = [
  { to: "/", label: "Home" },
  { to: "/send", label: "Send a gift" },
  { to: "/claim", label: "Claim a gift" },
  { to: "/share", label: "Get a gift link" },
];

const barLink = ({ isActive }: { isActive: boolean }) =>
  `border-b-[3px] pb-1 text-base font-bold transition-colors ${isActive ? "border-pay text-bottle" : "border-transparent text-bottle-soft hover:text-bottle"}`;

const rowLink = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-12 items-center gap-3 rounded-2xl px-3.5 text-base font-semibold transition-colors hover:bg-mist ${isActive ? "bg-mist" : ""}`;

const tabLink = ({ isActive }: { isActive: boolean }) =>
  `grid min-h-12 place-items-center rounded-2xl text-xs font-bold transition-colors ${isActive ? "bg-pay text-bottle" : "text-white"}`;

export default function Layout() {
  const { token, email, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const [lastPath, setLastPath] = useState(location.pathname);
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname);
    setOpen(false);
  }
  const initial = (email ?? "2").charAt(0).toUpperCase();

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="relative z-30">
        <div className="mx-auto flex h-16 max-w-[85rem] items-center justify-between gap-4 px-5 sm:px-10 lg:h-[4.5rem]">
          <Link to={token ? "/dashboard" : "/"} aria-label="2kay home">
            <Logo />
          </Link>

          {/* Laptop */}
          <nav className="hidden items-center gap-8 lg:flex" aria-label="Main">
            {token ? (
              BAR.map((item) => (
                <NavLink key={item.to} to={item.to} className={barLink}>{item.label}</NavLink>
              ))
            ) : (
              GUEST_LINKS.slice(1).map((item) => (
                <NavLink key={item.to} to={item.to} className={barLink}>{item.label}</NavLink>
              ))
            )}
          </nav>

          <div className="hidden items-center gap-3 lg:flex">
            {token ? (
              <>
                <ButtonLink to="/send" size="sm">Send a gift</ButtonLink>
                <details key={location.pathname} className="relative">
                  <summary aria-label="Account menu" className="grid size-11 cursor-pointer list-none place-items-center rounded-full bg-mint text-base font-extrabold transition-colors hover:bg-pay-soft [&::-webkit-details-marker]:hidden">
                    {initial}
                  </summary>
                  <div className="absolute right-0 top-full z-40 mt-3 w-72 rounded-3xl bg-white p-3 shadow-[0_24px_40px_-16px_rgb(7_42_35/0.35)]">
                    <p className="truncate px-3.5 py-2 text-sm text-bottle-soft">{email}</p>
                    {ACCOUNT_MENU.map((item) => (
                      <NavLink key={item.to} to={item.to} className={rowLink}>{item.label}</NavLink>
                    ))}
                    <button type="button" onClick={logout} className="mt-1.5 flex min-h-12 w-full items-center rounded-2xl border-t-2 border-dotted border-pay-soft px-3.5 text-base font-semibold text-coral transition-colors hover:bg-coral/8">
                      Log out
                    </button>
                  </div>
                </details>
              </>
            ) : (
              <>
                <ButtonLink to="/login" variant="ghost">Log in</ButtonLink>
                <ButtonLink to="/send" size="sm">Send a gift</ButtonLink>
              </>
            )}
          </div>

          {/* Phone: signed in gets an avatar (the tab bar holds the links); a guest gets the menu button */}
          {token ? (
            <span className="grid size-11 place-items-center rounded-full bg-mint font-extrabold lg:hidden" aria-hidden="true">{initial}</span>
          ) : (
            <button type="button" className="grid size-11 place-items-center rounded-full hover:bg-mint lg:hidden" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="guest-menu" aria-label={open ? "Close menu" : "Open menu"}>
              {open ? <X size={24} /> : <Menu size={24} />}
            </button>
          )}
        </div>

        {!token && open && (
          <nav id="guest-menu" className="absolute inset-x-0 top-full border-t border-line bg-white px-5 pb-6 pt-3 shadow-[0_24px_40px_-16px_rgb(7_42_35/0.25)] lg:hidden" aria-label="Main">
            {GUEST_LINKS.map((item) => (
              <NavLink key={item.to} to={item.to} className={rowLink}>{item.label}</NavLink>
            ))}
            <NavLink to="/login" className={rowLink}>
              <LogIn size={20} aria-hidden={true} />
              Log in
            </NavLink>
            <ButtonLink to="/send" size="lg" full className="mt-3">Send a gift</ButtonLink>
          </nav>
        )}
      </header>

      <main className={`flex-1 ${token ? "pb-28 lg:pb-0" : ""}`}>
        <Outlet />
      </main>

      {!token && (
        <footer className="mt-24 overflow-hidden bg-night text-white">
          <div className="mx-auto flex max-w-[85rem] flex-col gap-10 px-5 pt-14 sm:flex-row sm:justify-between sm:px-10">
            <div className="max-w-sm">
              <Logo tone="dark" />
              <p className="mt-4 text-white/70">Send a gift to a handle, in your own currency. They cash out in naira.</p>
            </div>
            <div className="flex flex-col gap-2.5 font-semibold text-white/85">
              <Link to="/send" className="hover:text-pay">Send a gift</Link>
              <Link to="/claim" className="hover:text-pay">Claim a gift</Link>
              <Link to="/share" className="hover:text-pay">Get a gift link</Link>
              <Link to="/login" className="hover:text-pay">Log in</Link>
            </div>
          </div>
          <p aria-hidden="true" className="mt-10 h-[4.5rem] select-none overflow-hidden text-center font-display text-[6.25rem] font-extrabold leading-none tracking-tight text-white/[0.07] sm:h-[13rem] sm:text-[20.5rem]">2kay</p>
          <p className="border-t border-rule px-5 py-5 text-center text-sm text-white/55">Payments by Kora.</p>
        </footer>
      )}

      {token && (
        <>
          <nav className="fixed inset-x-0 bottom-0 z-30 bg-mist px-3 pb-3.5 pt-2.5 lg:hidden" aria-label="Main">
            <div className="grid grid-cols-5 gap-1 rounded-3xl bg-bottle p-2">
              {TABS.map((tab) => (
                <NavLink key={tab.to} to={tab.to} className={tabLink}>{tab.label}</NavLink>
              ))}
              <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="menu-sheet" className={`grid min-h-12 place-items-center rounded-2xl text-xs font-bold transition-colors ${open ? "bg-pay text-bottle" : "text-white"}`}>
                Menu
              </button>
            </div>
          </nav>

          {open && (
            <div id="menu-sheet" className="fixed inset-0 z-20 overflow-y-auto bg-white px-5 pb-32 pt-20 lg:hidden">
              <p className="truncate pb-2 text-sm text-bottle-soft">{email}</p>
              {SHEET_GROUPS.map((group) => (
                <div key={group.title} className="mb-4">
                  <p className="px-3.5 pb-1 pt-2 text-sm font-bold text-bottle-soft">{group.title}</p>
                  {group.items.map((item) => (
                    <NavLink key={item.to} to={item.to} className={rowLink}>
                      <item.icon size={20} aria-hidden={true} />
                      {item.label}
                    </NavLink>
                  ))}
                </div>
              ))}
              <button type="button" onClick={logout} className="flex min-h-12 w-full items-center gap-3 rounded-2xl border-2 border-coral px-3.5 text-base font-bold text-coral">
                <LogOut size={20} aria-hidden="true" />
                Log out
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}