import React, { Suspense } from "react";
import { oublierRechargement } from "./pageLazy.js";

// Attend le telechargement de la page et, si elle ne peut pas s'ouvrir (connexion coupee, nouvelle version du site, erreur d'affichage),
// montre un message clair avec un bouton "Recharger" au lieu d'un ecran blanc. Changer de page remet la garde a zero (cle).
const ERREUR_TELECHARGEMENT = /dynamically imported module|importing a module script|failed to fetch|loading chunk|loading css chunk|error loading dynamically/i;
class Garde extends React.Component {
  constructor(props) { super(props); this.state = { erreur: null }; }
  static getDerivedStateFromError(erreur) { return { erreur }; }
  componentDidCatch(erreur) { try { console.error(erreur); } catch (e) { /* ignore */ } }
  render() {
    if (!this.state.erreur) return this.props.children;
    const recharger = () => { oublierRechargement(); window.location.reload(); };
    const telechargement = ERREUR_TELECHARGEMENT.test(String((this.state.erreur && this.state.erreur.message) || this.state.erreur || ""));
    return (
      <div className="login-error" style={{ margin: "16px 0", display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
        <span>{telechargement
          ? "Cette page n'a pas pu s'ouvrir (connexion coupee ou nouvelle version du site). Verifie la connexion puis recharge."
          : "Cette page a rencontre une erreur d'affichage. Recharge la page ; si cela continue, previens le responsable informatique."}</span>
        <button type="button" className="btn-sm btn-gray-cancel" onClick={recharger}>Recharger</button>
      </div>
    );
  }
}

export default function PageSuspense({ cle, children }) {
  return (
    <Garde key={cle}>
      <Suspense fallback={<p style={{ color: "var(--text-dim)" }}>Chargement...</p>}>{children}</Suspense>
    </Garde>
  );
}
