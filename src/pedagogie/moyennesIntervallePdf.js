import { ajouterTagWorlfinity } from "../pdfTag.js";
import { formatJsPdf, tailleFeuille } from "./papier.js";
import { valeurCellule } from "../moyennesIntervalle.js";
// Liste des eleves d'un intervalle de moyenne en PDF (jsPDF + jspdf-autotable), meme en-tete que les palmares :
// logo, nom de l'etablissement, titre, double filet ; le tableau se repete sur plusieurs pages avec sa ligne de titres.

const MARINE = [22, 52, 92];
const SOURDINE = [95, 104, 118];
const TEXTE = [25, 28, 34];
const ZEBRE = [247, 249, 252];
const LIGNE = [165, 174, 188];

function ajuster(doc, texte, largeurMax, taille, minTaille) {
  let fs = taille;
  doc.setFontSize(fs);
  while (fs > minTaille && doc.getTextWidth(texte) > largeurMax) { fs -= 0.25; doc.setFontSize(fs); }
  let t = String(texte);
  if (doc.getTextWidth(t) > largeurMax) {
    while (t.length > 1 && doc.getTextWidth(t + "...") > largeurMax) t = t.slice(0, -1);
    t = t + "...";
  }
  return t;
}

// dessine l'en-tete et renvoie la position y ou commence le tableau
function entete(doc, W, M, etab, logo, titre, infos) {
  const L = M, R = W - M, CW = R - L;
  let y = M;
  const logoH = 19;
  if (logo) {
    const ww = Math.min(30, logoH * logo.ratio);
    const hh = ww / logo.ratio > logoH ? logoH : ww / logo.ratio;
    try { doc.addImage(logo.data, logo.fmt, L, y, ww, hh); } catch (er) { /* logo ignore */ }
  }
  const cx = W / 2;
  const largeurTexte = CW - 2 * 36;
  doc.setTextColor(...TEXTE);
  doc.setFont("times", "bolditalic");
  doc.text(ajuster(doc, etab.nom, largeurTexte, 21, 12), cx, y + 7.2, { align: "center" });
  doc.setFont("helvetica", "bold"); doc.setTextColor(...MARINE);
  doc.setCharSpace(1.2); doc.setFontSize(11.5);
  doc.text(ajuster(doc, titre, largeurTexte, 11.5, 8), cx, y + 13.6, { align: "center" });
  doc.setCharSpace(0);
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...SOURDINE);
  if (etab.details) doc.text(ajuster(doc, etab.details, largeurTexte, 8.5, 6), cx, y + 18.2, { align: "center" });
  y += logoH + 2;
  doc.setDrawColor(...MARINE); doc.setLineWidth(0.8); doc.line(L, y, R, y);
  doc.setLineWidth(0.25); doc.line(L, y + 1.2, R, y + 1.2);
  y += 6.4;
  doc.setTextColor(...TEXTE);
  infos.forEach((t, i) => {
    doc.setFont("helvetica", i === 0 ? "bold" : "normal"); doc.setFontSize(i === 0 ? 10.5 : 9);
    doc.text(ajuster(doc, t, CW, i === 0 ? 10.5 : 9, 6.5), L, y);
    y += i === 0 ? 5.4 : 4.6;
  });
  return y + 1.6;
}

// p : { colonnes, lignes, supplement, titre, infos:[...], note, settings, logo, dim, JsPDF, autoTable }  ->  document jsPDF (le fichier est enregistre par l'appelant)
export function creerListePdf(p) {
  const st = p.settings || {};
  const etab = {
    nom: st.nom_etablissement || "Établissement",
    details: [st.adresse, st.telephone ? "Tél : " + st.telephone : "", st.email].filter(Boolean).join("   •   ")
  };
  const n = p.colonnes.length;
  const paysage = n > 6;
  const doc = new p.JsPDF({ orientation: paysage ? "landscape" : "portrait", unit: "mm", format: formatJsPdf({ dim: p.dim }, paysage) });
  const { W, H } = tailleFeuille({ dim: p.dim }, paysage);
  const M = 10;
  // la hauteur de l'en-tete est la meme sur chaque page : on la mesure une fois
  const yTableau = entete(doc, W, M, etab, p.logo, p.titre, p.infos);
  const taille = n > 9 ? 7.5 : n > 6 ? 8.5 : 9.5;
  const styles = {};
  p.colonnes.forEach((c, i) => { styles[i] = { halign: c.align === "center" ? "center" : "left", ...(c.libre ? { minCellWidth: 24 } : {}) }; });
  p.autoTable(doc, {
    startY: yTableau,
    margin: { top: yTableau, left: M, right: M, bottom: M + 9 },
    head: [p.colonnes.map((c) => c.titre)],
    body: p.lignes.map((l, i) => p.colonnes.map((c) => valeurCellule(l, c.cle, i + 1, p.supplement))),
    theme: "grid",
    showHead: "everyPage",
    styles: { font: "helvetica", fontSize: taille, cellPadding: 1.7, textColor: TEXTE, lineColor: LIGNE, lineWidth: 0.2, minCellHeight: 7.2, valign: "middle", overflow: "linebreak" },
    headStyles: { fillColor: MARINE, textColor: [255, 255, 255], halign: "center", fontStyle: "bold" },
    alternateRowStyles: { fillColor: ZEBRE },
    columnStyles: styles,
    didDrawPage: () => { entete(doc, W, M, etab, p.logo, p.titre, p.infos); }
  });
  const total = doc.getNumberOfPages();
  const aujourdhui = new Date().toLocaleDateString("fr-FR");
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...SOURDINE);
    doc.text("Édité le " + aujourdhui, M, H - M + 1);
    doc.text("Page " + i + " / " + total, W - M, H - M + 1, { align: "right" });
  }
  if (p.note) {
    doc.setPage(total);
    const fin = (doc.lastAutoTable && doc.lastAutoTable.finalY) || yTableau;
    if (fin + 6 < H - M - 6) { doc.setFont("helvetica", "italic"); doc.setFontSize(8); doc.setTextColor(...SOURDINE); doc.text(p.note, M, fin + 5); }
  }
  ajouterTagWorlfinity(doc);
  return doc;
}
