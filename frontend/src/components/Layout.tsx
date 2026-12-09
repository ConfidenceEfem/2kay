import { useState } from "react";
import type { ComponentType } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { ChevronDown, Gift, HandCoins, History, KeyRound, LayoutDashboard, Link2, LogIn, LogOut, Menu, Plus, ShieldCheck, Users, Wallet, X } from "lucide-react";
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
const MY_GIFTS: NavItem = { to: "/dashboard", label: "My gifts", icon: LayoutDashboard };
const WITHDRAW: NavItem = { to: "/withdraw", label: "Withdraw", icon: Wallet };
const HISTORY: NavItem = { to: "/history", label: "Gift history", icon: History };
const CLAIM: NavItem = { to: "/claim", label: "Claim a handle", icon: Plus };
const VERIFY: NavItem = { to: "/verify", label: "Verify identity", icon: ShieldCheck };
const PIN: NavItem = { to: "/pin", label: "Withdrawal PIN", icon: KeyRound };

// Signed in: the same links the dashboard has, grouped by what you are doing
const MEMBER_GROUPS: { title: string; items: NavItem[] }[] = [
  { title: "Send", items: [SEND_A_GIFT, SEND_TO_MANY, FUNDRAISERS, GIFT_LINK] },
  { title: "Your money", items: [MY_GIFTS, WITHDRAW, HISTORY, CLAIM] },
  { title: "Account", items: [VERIFY, PIN] },
];

const GUEST_ITEMS: NavItem[] = [SEND_A_GIFT, { ...CLAIM, label: "Claim a gift", icon: Gift }, GIFT_LINK];

// Desktop: the everyday links sit in the bar, the rest live under "More"
const DESKTOP_MEMBER: NavItem[] = [SEND_A_GIFT, MY_GIFTS, WITHDRAW, FUNDRAISERS];
const DESKTOP_MORE: NavItem[] = [SEND_TO_MANY, HISTORY, CLAIM, GIFT_LINK, VERIFY, PIN];

const barLink = ({ isActive }: { isActive: boolean }) =>
  `rounded-full px-3.5 py-2 text-[0.95rem] font-semibold transition hover:bg-bottle/8 ${isActive ? "bg-bottle/10" : ""}`;

const rowLink = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-12 items-center gap-3 rounded-2xl px-3 text-base font-semibold transition hover:bg-bottle/8 ${isActive ? "bg-pay-soft" : ""}`;

export default function Layout() {
  const { token, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const [lastPath, setLastPath] = useState(location.pathname);
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname);
    setOpen(false);
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-bottle/10 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" aria-label="2kay home">
            <Logo />
          </Link>

          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
            {token ? (
              <>
                {DESKTOP_MEMBER.map((item) => (
                  <NavLink key={item.to} to={item.to} className={barLink}>{item.label}</NavLink>
                ))}
                <details key={location.pathname} className="relative">
                  <summary className="flex cursor-pointer list-none items-center gap-1 rounded-full px-3.5 py-2 text-[0.95rem] font-semibold transition hover:bg-bottle/8 [&::-webkit-details-marker]:hidden">
                    More
                    <ChevronDown size={16} aria-hidden="true" />
                  </summary>
                  <div className="absolute right-0 top-full z-40 mt-2 w-60 rounded-3xl border border-bottle/10 bg-white p-2 shadow-[0_16px_40px_-12px_rgb(11_61_51/0.3)]">
                    {DESKTOP_MORE.map((item) => (
                      <NavLink key={item.to} to={item.to} className={rowLink}>
                        <item.icon size={18} aria-hidden={true} />
                        {item.label}
                      </NavLink>
                    ))}
                    <button type="button" onClick={logout} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 text-base font-semibold transition hover:bg-coral/10 hover:text-coral">
                      <LogOut size={18} aria-hidden="true" />
                      Log out
                    </button>
                  </div>
                </details>
              </>
            ) : (
              <>
                {GUEST_ITEMS.slice(0, 2).map((item) => (
                  <NavLink key={item.to} to={item.to} className={barLink}>{item.label}</NavLink>
                ))}
                <NavLink to="/login" className={barLink}>Log in</NavLink>
                <ButtonLink to="/signup" size="md" className="ml-2">Create account</ButtonLink>
              </>
            )}
          </nav>

          <button type="button" className="grid size-11 place-items-center rounded-full hover:bg-bottle/8 lg:hidden" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? "Close menu" : "Open menu"}>
            {open ? <X size={24} /> : <Menu size={24} />}
          </button>
        </div>

        {open && (
          <nav id="mobile-menu" className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-bottle/10 bg-white px-4 pb-6 pt-3 lg:hidden" aria-label="Main">
            {token ? (
              <>
                {MEMBER_GROUPS.map((group) => (
                  <div key={group.title} className="mb-3">
                    <p className="px-3 pb-1 pt-2 text-sm font-semibold text-bottle-soft">{group.title}</p>
                    {group.items.map((item) => (
                      <NavLink key={item.to} to={item.to} className={rowLink}>
                        <item.icon size={20} aria-hidden={true} />
                        {item.label}
                      </NavLink>
                    ))}
                  </div>
                ))}
                <button type="button" onClick={logout} className="flex min-h-12 w-full items-center gap-3 rounded-2xl border-2 border-bottle/12 px-3 text-base font-semibold transition hover:border-coral hover:text-coral">
                  <LogOut size={20} aria-hidden="true" />
                  Log out
                </button>
              </>
            ) : (
              <>
                {GUEST_ITEMS.map((item) => (
                  <NavLink key={item.to} to={item.to} className={rowLink}>
                    <item.icon size={20} aria-hidden={true} />
                    {item.label}
                  </NavLink>
                ))}
                <NavLink to="/login" className={rowLink}>
                  <LogIn size={20} aria-hidden={true} />
                  Log in
                </NavLink>
                <ButtonLink to="/signup" size="lg" full className="mt-3">Create account</ButtonLink>
              </>
            )}
          </nav>
        )}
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
            {token ? <Link to="/dashboard" className="hover:text-pay">My gifts</Link> : <Link to="/login" className="hover:text-pay">Log in</Link>}
          </div>
        </div>
        <p className="border-t border-white/10 px-6 py-5 text-center text-sm text-white/55">Built for the Kora hackathon. Payments by Kora.</p>
      </footer>
    </div>
  );
}