import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const TITLES: [RegExp, string][] = [
  [/^\/$/, "2kay | Send a gift in your currency"],
  [/^\/send\/bulk/, "Send to many"],
  [/^\/send|^\/to\//, "Send a gift"],
  [/^\/gift\//, "Your gift"],
  [/^\/login/, "Log in"],
  [/^\/signup/, "Create account"],
  [/^\/claim/, "Claim a handle"],
  [/^\/dashboard/, "Dashboard"],
  [/^\/history/, "Gift history"],
  [/^\/verify/, "Verify identity"],
  [/^\/pin/, "Withdrawal PIN"],
  [/^\/withdraw/, "Withdraw"],
  [/^\/admin/, "Review queue"],
  [/^\/fundraisers/, "Fundraisers"],
  [/^\/c\//, "Fundraiser"],
  [/^\/share/, "Gift link and QR"],
];

// On every page change: start at the top, and give the tab a title that says where you are
export default function RouteEffects() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
    const hit = TITLES.find(([re]) => re.test(pathname));
    document.title = hit ? (pathname === "/" ? hit[1] : `${hit[1]} | 2kay`) : "Page not found | 2kay";
  }, [pathname]);
  return null;
}