import React, { useState, useMemo } from "react";

// Graphiques des tableaux de bord, dessines en SVG / HTML sans bibliotheque.
// Regles : une seule echelle ; marques fines (colonnes 24 px au plus, bout arrondi) ; grille discrete ; legende des que deux series ;
// info-bulle au survol ET au clavier ; le meme contenu est disponible en tableau ("Voir les chiffres") ; les textes ne prennent jamais la couleur de la serie.

const nombre = (v) => Number(v || 0);
export const formatNombre = (n) => nombre(n).toLocaleString();
export function compact(n) {
  const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, "") + " M";
  if (a >= 1e4) return Math.round(n / 1e3) + " k";
  return Math.round(n).toLocaleString();
}

// Echelle "ronde" : 0 / 25 / 50 / 75 / 100 ...
export function echelle(max, nbGraduations = 4) {
  if (!(max > 0)) return { haut: 1, pas: 1, graduations: [0, 1] };
  const brut = max / nbGraduations;
  const p = Math.pow(10, Math.floor(Math.log10(brut)));
  const pas = [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= brut) || 10 * p;
  const haut = pas * Math.ceil(max / pas - 1e-9);
  const graduations = [];
  for (let v = 0; v <= haut + pas / 1000; v += pas) graduations.push(Math.round(v * 1e6) / 1e6);
  return { haut, pas, graduations };
}

// Colonne dont seul le haut est arrondi (4 px), posee sur la ligne de base
function cheminColonne(x, y, l, h, r = 4) {
  if (h <= 0) return "";
  const rr = Math.min(r, l / 2, h);
  return "M" + x + "," + (y + h) + " L" + x + "," + (y + rr) + " Q" + x + "," + y + " " + (x + rr) + "," + y + " L" + (x + l - rr) + "," + y + " Q" + (x + l) + "," + y + " " + (x + l) + "," + (y + rr) + " L" + (x + l) + "," + (y + h) + " Z";
}

// points : [{ cle, libelle, valeur, repere (optionnel), details: [{ nom, valeur }] }]
//   repere = la meme mesure une periode plus tot (ex. meme mois l'an dernier) : petit trait gris sur la colonne
export function Colonnes({ points, format = formatNombre, nomValeur = "Cette année", nomRepere = "Un an plus tôt", unite = "", titre, hauteur = 250 }) {
  const [actif, setActif] = useState(-1);
  const L = 960, H = hauteur, mg = { g: 56, d: 12, h: 14, b: 28 };   // viewBox large : sur grand ecran les etiquettes restent a peu pres a leur taille normale
  const aRepere = (points || []).some((p) => p.repere !== null && p.repere !== undefined);
  const max = Math.max(0, ...(points || []).map((p) => Math.max(nombre(p.valeur), nombre(p.repere))));
  const ech = useMemo(() => echelle(max), [max]);
  const nb = (points || []).length || 1;
  const bande = (L - mg.g - mg.d) / nb;
  const lCol = Math.min(26, bande * 0.6);
  const yDe = (v) => mg.h + (H - mg.h - mg.b) * (1 - nombre(v) / ech.haut);
  const base = H - mg.b;
  const pt = actif >= 0 ? points[actif] : null;
  const cxActif = actif >= 0 ? mg.g + bande * (actif + 0.5) : 0;
  const gauche = Math.min(88, Math.max(12, (cxActif / L) * 100));
  return (
    <div className="tb-graphe">
      {aRepere && (
        <div className="tb-legende" aria-hidden="true">
          <span><i className="tb-cle tb-cle-col" />{nomValeur}</span>
          <span><i className="tb-cle tb-cle-trait" />{nomRepere}</span>
        </div>
      )}
      <div className="tb-graphe-zone">
        <svg viewBox={"0 0 " + L + " " + H} role="img" aria-label={titre || "Graphique en colonnes"} preserveAspectRatio="xMidYMid meet">
          {ech.graduations.map((g) => (
            <g key={g}>
              <line x1={mg.g} x2={L - mg.d} y1={yDe(g)} y2={yDe(g)} className="tb-grille" />
              <text x={mg.g - 8} y={yDe(g) + 4} textAnchor="end" className="tb-axe">{compact(g)}</text>
            </g>
          ))}
          {(points || []).map((p, i) => {
            const cx = mg.g + bande * (i + 0.5);
            const hCol = Math.max(0, base - yDe(p.valeur));
            const hasRepere = p.repere !== null && p.repere !== undefined;
            return (
              <g key={p.cle}>
                {actif === i && <rect x={mg.g + bande * i} y={mg.h} width={bande} height={base - mg.h} className="tb-survol" />}
                <path d={cheminColonne(cx - lCol / 2, yDe(p.valeur), lCol, hCol)} className={"tb-colonne" + (actif === i ? " tb-colonne-actif" : "")} />
                {hasRepere && nombre(p.repere) > 0 && <line x1={cx - lCol / 2 - 3} x2={cx + lCol / 2 + 3} y1={yDe(p.repere)} y2={yDe(p.repere)} className="tb-repere" />}
                <text x={cx} y={H - 9} textAnchor="middle" className="tb-axe">{p.libelle}</text>
                <rect x={mg.g + bande * i} y={0} width={bande} height={H - mg.b + 24} fill="transparent" tabIndex={0}
                  aria-label={p.libelle + " : " + format(p.valeur) + unite + (hasRepere ? ", un an plus tôt " + format(p.repere) + unite : "")}
                  onMouseEnter={() => setActif(i)} onMouseLeave={() => setActif(-1)} onFocus={() => setActif(i)} onBlur={() => setActif(-1)} />
              </g>
            );
          })}
          <line x1={mg.g} x2={L - mg.d} y1={base} y2={base} className="tb-ligne-base" />
        </svg>
        {pt && (
          <div className="tb-bulle" style={{ left: gauche + "%" }} role="status">
            <div className="tb-bulle-titre">{pt.libelle}</div>
            <div className="tb-bulle-valeur">{format(pt.valeur)}{unite}</div>
            {pt.repere !== null && pt.repere !== undefined && <div className="tb-bulle-ligne"><span>{nomRepere}</span><b>{format(pt.repere)}{unite}</b></div>}
            {(pt.details || []).filter((d) => nombre(d.valeur) !== 0).map((d) => <div key={d.nom} className="tb-bulle-ligne"><span>{d.nom}</span><b>{format(d.valeur)}{unite}</b></div>)}
          </div>
        )}
      </div>
      <TableauDuGraphique points={points} format={format} nomValeur={nomValeur} nomRepere={aRepere ? nomRepere : ""} />
    </div>
  );
}

// Les memes chiffres en tableau (toujours accessibles sans survol)
function TableauDuGraphique({ points, format, nomValeur, nomRepere }) {
  const noms = [];
  for (const p of points || []) for (const d of p.details || []) if (noms.indexOf(d.nom) < 0) noms.push(d.nom);
  return (
    <details className="tb-tableau">
      <summary>Voir les chiffres en tableau</summary>
      <div className="tb-tableau-defile">
        <table>
          <thead><tr><th>Période</th><th className="tb-num">{nomValeur}</th>{nomRepere && <th className="tb-num">{nomRepere}</th>}{noms.map((n) => <th key={n} className="tb-num">{n}</th>)}</tr></thead>
          <tbody>
            {(points || []).map((p) => (
              <tr key={p.cle}>
                <td>{p.libelle}</td>
                <td className="tb-num"><b>{format(p.valeur)}</b></td>
                {nomRepere && <td className="tb-num">{p.repere === null || p.repere === undefined ? "—" : format(p.repere)}</td>}
                {noms.map((n) => { const d = (p.details || []).find((x) => x.nom === n); return <td key={n} className="tb-num">{d ? format(d.valeur) : "—"}</td>; })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// Barres horizontales classees (une ligne par element, la plus grande en premier) : depenses par categorie, classes a surveiller...
// lignes : [{ cle, nom, valeur, aide (texte sous le nom), sousValeur (petit texte sous la valeur), pct (largeur de la barre), onClick, sansBarre (ligne qui regroupe plusieurs elements : pas de barre, elle ne se compare pas aux autres) }]
// Le plafond est celui des lignes qui ont une barre.
export function Barres({ lignes, format = formatNombre, unite = "", couleur = "var(--accent)", max }) {
  const plafond = max !== undefined ? max : Math.max(0, ...(lignes || []).filter((l) => !l.sansBarre).map((l) => nombre(l.valeur)));
  return (
    <ul className="tb-barres">
      {(lignes || []).map((l) => {
        // l.pct : largeur imposee (ex. part d'une facture encore a payer) ; sinon la valeur est comparee a la plus grande ligne
        const pct = l.pct !== undefined && l.pct !== null ? Math.max(0, Math.min(100, nombre(l.pct))) : (plafond > 0 && !l.sansBarre ? Math.max(0, Math.min(100, (nombre(l.valeur) / plafond) * 100)) : 0);
        const contenu = (
          <>
            <span className="tb-barre-nom">{l.nom}{l.aide && <small>{l.aide}</small>}</span>
            <span className="tb-barre-piste"><span className="tb-barre-rempli" style={{ width: pct + "%", background: l.couleur || couleur }} /></span>
            <span className="tb-barre-valeur">{format(l.valeur)}{unite}{l.sousValeur && <small>{l.sousValeur}</small>}</span>
          </>
        );
        return <li key={l.cle}>{l.onClick ? <button type="button" className="tb-barre tb-barre-lien" onClick={l.onClick}>{contenu}</button> : <div className="tb-barre">{contenu}</div>}</li>;
      })}
    </ul>
  );
}

// Jauge d'un taux (0 a 100 %) : le remplissage change de ton selon le niveau
export function Jauge({ pct, sensHaut = true, etiquette }) {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return <span className="tb-jauge-vide">—</span>;
  const p = Math.max(0, Math.min(100, pct));
  const bon = sensHaut ? p : 100 - p;
  const ton = bon >= 80 ? "ok" : bon >= 50 ? "moyen" : "faible";
  return (
    <span className="tb-jauge" role="img" aria-label={(etiquette ? etiquette + " : " : "") + Math.round(p) + " %"}>
      <span className="tb-jauge-piste"><span className={"tb-jauge-rempli tb-ton-" + ton} style={{ width: p + "%" }} /></span>
      <span className="tb-jauge-val">{Math.round(p)} %</span>
    </span>
  );
}

// Comparaison avec une periode de reference : fleche + signe + texte (jamais la couleur seule)
export function Variation({ pct, avant, format = formatNombre, unite = "", libelle = "l'an dernier", montantSeul = false }) {
  if (avant === null || avant === undefined) return null;
  if (pct === null || pct === undefined) return <span className="tb-variation tb-var-neutre">{libelle} : {format(avant)}{unite}</span>;
  const hausse = pct > 0.05, baisse = pct < -0.05;
  const cls = hausse ? "tb-var-hausse" : baisse ? "tb-var-baisse" : "tb-var-neutre";
  const fleche = hausse ? "▲" : baisse ? "▼" : "■";
  return <span className={"tb-variation " + cls}>{fleche} {pct > 0 ? "+" : ""}{pct.toFixed(Math.abs(pct) < 10 ? 1 : 0).replace(".", ",")} % <span className="tb-var-ref">vs {libelle} ({format(avant)}{unite})</span></span>;
}
