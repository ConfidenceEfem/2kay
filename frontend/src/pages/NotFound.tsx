import { ButtonLink } from "../components/Button";

export default function NotFound() {
  return (
    <section className="mx-auto max-w-xl px-6 py-24 text-center">
      <p className="font-display text-7xl font-extrabold text-pay-deep">404</p>
      <h1 className="mt-4 font-display text-2xl font-bold">This page doesn't exist</h1>
      <p className="mt-3 text-bottle-soft">The link may be broken or the page may have moved.</p>
      <ButtonLink to="/" className="mt-8">Back to home</ButtonLink>
    </section>
  );
}