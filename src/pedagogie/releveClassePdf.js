// Notes du bulletin de classe en PDF (Notes & Evaluations > Bulletin de classe) : impression ou telechargement.
// Le tableau est celui de l'ecran (rang, eleve, notes de chaque matiere par categorie, total et moyenne de chaque categorie, total et moyenne generaux),
// les eleves sont classes par RANG (1er, 2e, ...) et non par ordre alphabetique. A rang egal : ordre alphabetique ; sans moyenne : a la fin.
// Le format du papier est celui de Documents imprimables : le choix memorise sur cet ordinateur, sinon le reglage de l'ecole (Parametres).
import { ajouterTagWorlfinity } from "../pdfTag.js";
import { resoudre, lireLocal, tailleFeuille, formatJsPdf } from "./papier.js";
import { chargerLogo } from "./bulletinPdf.js";

const MARINE = [22, 52, 92];
const MARINE2 = [48, 84, 130];
const CLAIR = [232, 238, 246];
const TOTAL1 = [238, 243, 250];
const TOTAL2 = [226, 235, 247];
const LIGNE = [165, 174, 188];
const ZEBRE = [247, 249, 252];
const TEXTE = [25, 28, 34];
const SOURDINE = [95, 104, 118];
const TIRET = [150, 158, 170];

const virg = (v) => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? "-" : String(Math.round(Number(v) * 100) / 100).replace(".", ","));
const slug = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "").trim();

// Nom du fichier : Notes_bulletin_7AF_SalleA_ControleI
export function nomFichierReleve(classe, salle, periode) {
  return ["Notes_bulletin", slug(classe), slug(salle), slug(periode)].filter(Boolean).join("_");
}

// Eleves classes par rang (1er, 2e, ...) ; a rang egal l'ordre recu (alphabetique) est conserve ; sans rang : a la fin
export function ordreRang(eleves) {
  return (eleves || []).map((e, i) => [e, i])
    .sort(([a, i], [b, j]) => (a.rang && b.rang ? a.rang - b.rang : a.rang ? -1 : b.rang ? 1 : 0) || i - j)
    .map(([e]) => e);
}

// Abreviation d'une matiere (meme regle que le palmares) : son code, sinon 4 lettres du nom ; jamais deux fois la meme
export function abreviation(m, utilises) {
  let a = String(m.code || "").trim().toUpperCase();
  if (!a || a.length > 6) a = String(m.nom || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 4);
  if (!a) a = "MAT";
  let cand = a, k = 2;
  while (utilises.has(cand)) { cand = a + k; k++; }
  utilises.add(cand);
  return cand;
}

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

const HAUT_ENTETE = 31; // hauteur de l'en-tete (mm) sous la marge

// En-tete d'une page : logo, nom de l'etablissement, titre, classe / periode / annee
function entete(doc, W, M, ctx) {
  const { etab, logo, classe, salle, annee, periode, base } = ctx;
  const L = M, R = W - M, CW = R - L, cx = W / 2;
  let y = M;
  const logoH = 17;
  if (logo) {
    const ww = Math.min(28, logoH * logo.ratio);
    const hh = ww / logo.ratio > logoH ? logoH : ww / logo.ratio;
    try { doc.addImage(logo.data, logo.fmt, L, y, ww, hh); } catch (er) { /* logo ignore */ }
  }
  const largeurTexte = CW - 2 * 34;
  doc.setTextColor(...TEXTE);
  doc.setFont("times", "bolditalic");
  doc.text(ajuster(doc, etab.nom, largeurTexte, 19, 11), cx, y + 6.4, { align: "center" });
  doc.setFont("helvetica", "bold"); doc.setTextColor(...MARINE);
  doc.setCharSpace(1.1);
  doc.text(ajuster(doc, "NOTES DU BULLETIN DE CLASSE", largeurTexte, 11, 8), cx, y + 12.4, { align: "center" });
  doc.setCharSpace(0);
  doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...SOURDINE);
  if (etab.details) doc.text(ajuster(doc, etab.details, largeurTexte, 8, 6), cx, y + 16.6, { align: "center" });
  y += logoH + 1.6;
  doc.setDrawColor(...MARINE); doc.setLineWidth(0.8); doc.line(L, y, R, y);
  doc.setLineWidth(0.25); doc.line(L, y + 1.1, R, y + 1.1);
  y += 6;
  doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(...TEXTE);
  doc.text("Classe : " + classe + (salle ? "  -  " + salle : ""), L, y);
  if (periode) doc.text("Période : " + periode, cx, y, { align: "center" });
  doc.text("Année scolaire : " + annee, R, y, { align: "right" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(7.6); doc.setTextColor(...SOURDINE);
  doc.text("Classés par rang (1er, 2e, ...) - moyennes sur " + base, L, y + 4.2);
}

function pied(doc, W, H, M, st, numero, total) {
  doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...SOURDINE);
  doc.text("Page " + numero + " / " + total, M, H - M + 1);
  if (st.nom_etablissement) { doc.setFont("times", "italic"); doc.text(st.nom_etablissement, W - M, H - M + 1, { align: "right" }); }
}

/**
 * data : reponse de /api/notes/bulletin ; mode : "print" | "download" ; logoUrl : adresse du logo (ou null).
 * Retourne { ok, nomFichier, feuille } ; ok = false si la fenetre d'impression a ete bloquee. Lance une Error si rien a imprimer ou papier invalide.
 * Toujours TOUS les eleves de la classe (ou de la salle) : la recherche a l'ecran ne change pas le PDF.
 */
export async function releveClasse({ data, classe, salle, annee, periode, settings, mode, logoUrl }) {
  if (!data || !(data.categories || []).length) throw new Error("Aucune matière n'est affectée à cette classe.");
  if (!(data.eleves || []).length) throw new Error("Aucun élève à afficher.");
  const feuille = resoudre(lireLocal(), settings);
  if (!feuille.ok) throw new Error(feuille.erreur);
  const w = mode === "print" ? window.open("", "_blank") : null; // ouverte tout de suite : sinon le navigateur bloque la fenetre
  if (mode === "print" && !w) return { ok: false, nomFichier: "", feuille: feuille.nom };
  try {
    const { jsPDF } = await import("jspdf");
    const autoTable = (await import("jspdf-autotable")).default;
    const st = settings || {};
    const logo = logoUrl ? await chargerLogo(logoUrl) : null;
    const etab = { nom: st.nom_etablissement || "Établissement", details: [st.adresse, st.telephone ? "Tél : " + st.telephone : "", st.email].filter(Boolean).join("   •   ") };
    const dim = { dim: { largeur: feuille.largeur, hauteur: feuille.hauteur } };
    const { W, H } = tailleFeuille(dim, true);
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: formatJsPdf(dim, true) });
    const M = 8, avail = W - 2 * M;
    const ctx = { etab, logo, classe: classe || "", salle: salle || "", annee: annee || "", periode: periode || "", base: data.base };

    // ---- colonnes ----
    const eleves = ordreRang(data.eleves);
    const colSalle = !!(data.a_salles && !data.salle);
    const utilises = new Set();
    const cats = data.categories.map((k) => ({ ...k, matieres: k.matieres.map((m) => ({ ...m, abr: abreviation(m, utilises) })) }));
    const nNum = cats.reduce((a, k) => a + k.matieres.length + 2, 0) + 2;
    let wRang = 9, wSalle = colSalle ? 16 : 0, wNom = 46;
    let wNum = (avail - wRang - wSalle - wNom) / nNum;
    if (wNum < 9) { wNom = Math.max(30, avail - wRang - wSalle - 9 * nNum); wNum = (avail - wRang - wSalle - wNom) / nNum; }
    wNum = Math.max(5, Math.min(wNum, 18));
    wNom = Math.min(70, avail - wRang - wSalle - wNum * nNum);
    if (wNom < 24) wNom = 24;
    const largeurTab = wRang + wSalle + wNom + wNum * nNum;
    const gauche = M + Math.max(0, (avail - largeurTab) / 2);
    const fs = Math.max(5.2, Math.min(8.4, wNum * 0.78));

    const types = ["rang", "nom"]; // type de chaque colonne, pour les styles
    if (colSalle) types.push("salle");
    const head1 = [{ content: "Rang", rowSpan: 2 }, { content: "Élève", rowSpan: 2, styles: { halign: "left" } }];
    if (colSalle) head1.push({ content: "Salle", rowSpan: 2 });
    const head2 = [];
    const colStyles = { 0: { cellWidth: wRang }, 1: { cellWidth: wNom, halign: "left" } };
    if (colSalle) colStyles[2] = { cellWidth: wSalle };
    let ci = types.length;
    cats.forEach((k, j) => {
      head1.push({ content: k.nom, colSpan: k.matieres.length + 2, styles: { fillColor: j % 2 === 0 ? MARINE : MARINE2 } });
      k.matieres.forEach((m) => { head2.push({ content: m.abr + "\n/" + virg(m.coefficient) }); types.push("note"); colStyles[ci++] = { cellWidth: wNum }; });
      head2.push({ content: "Total\n/" + virg(k.max_total) }); types.push("tot"); colStyles[ci++] = { cellWidth: wNum };
      head2.push({ content: "Moy.\n/" + data.base }); types.push("moy"); colStyles[ci++] = { cellWidth: wNum };
    });
    head1.push({ content: "Général", colSpan: 2, styles: { fillColor: MARINE } });
    head2.push({ content: "Total\n/" + virg(data.max_total) }); types.push("tot"); colStyles[ci++] = { cellWidth: wNum };
    head2.push({ content: "Moy.\n/" + data.base }); types.push("moy"); colStyles[ci++] = { cellWidth: wNum };
    const body = eleves.map((e) => {
      const l = [e.rang ? String(e.rang) : "-", String(e.nom || "").trim() + " " + String(e.prenom || "").trim()];
      if (colSalle) l.push(e.salle || "-");
      cats.forEach((k) => {
        k.matieres.forEach((m) => l.push(virg(e.points ? e.points[m.id] : null)));
        const c = (e.cats && e.cats[k.key]) || {};
        l.push(virg(c.total)); l.push(virg(c.moyenne));
      });
      l.push(virg(e.total)); l.push(virg(e.moyenne));
      return l;
    });

    autoTable(doc, {
      head: [head1, head2], body,
      startY: M + HAUT_ENTETE, margin: { top: M + HAUT_ENTETE, left: gauche, right: W - gauche - largeurTab, bottom: M + 9 },
      theme: "grid", tableWidth: largeurTab, columnStyles: colStyles,
      styles: { font: "helvetica", fontSize: fs, cellPadding: { top: 1, bottom: 1, left: 0.7, right: 0.7 }, lineColor: LIGNE, lineWidth: 0.12, textColor: TEXTE, halign: "center", valign: "middle", overflow: "linebreak" },
      headStyles: { fillColor: MARINE, textColor: 255, fontStyle: "bold", fontSize: Math.max(5, fs - 0.5), lineColor: MARINE2, lineWidth: 0.12 },
      alternateRowStyles: { fillColor: ZEBRE },
      didParseCell: (d) => {
        const t = types[d.column.index];
        if (d.section === "head" && d.row.index === 1) { d.cell.styles.fillColor = CLAIR; d.cell.styles.textColor = MARINE; d.cell.styles.fontSize = Math.max(4.8, fs - 0.9); }
        if (d.section !== "body") return;
        if (t === "rang") { d.cell.styles.fontStyle = "bold"; d.cell.styles.textColor = MARINE; }
        if (t === "nom") { d.cell.styles.fontStyle = "bold"; d.cell.styles.fontSize = Math.min(8.8, fs + 0.4); }
        if (t === "tot" || t === "moy") { d.cell.styles.fontStyle = "bold"; d.cell.styles.fillColor = d.row.index % 2 === 0 ? TOTAL1 : TOTAL2; }
        if (t === "moy") d.cell.styles.textColor = MARINE;
        if (d.cell.raw === "-" && t !== "nom") d.cell.styles.textColor = TIRET;
      },
      didDrawPage: () => entete(doc, W, M, ctx)
    });

    // ---- legende des abreviations ----
    let y = doc.lastAutoTable.finalY + 4;
    const leg = "Matières : " + cats.flatMap((k) => k.matieres.map((m) => m.abr + " = " + m.nom + " (/" + virg(m.coefficient) + ")")).join("   •   ") +
      (data.controle_general ? "   —   Contrôle général : valeur calculée automatiquement." : "") + (data.salle ? "   —   Le rang est calculé parmi les élèves de la salle." : "");
    doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(...SOURDINE);
    const lignes = doc.splitTextToSize(leg, avail);
    if (y + lignes.length * 3.2 > H - M - 7) { doc.addPage(); entete(doc, W, M, ctx); y = M + HAUT_ENTETE; doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(...SOURDINE); }
    doc.text(lignes, M, y);

    const total = doc.getNumberOfPages();
    for (let p = 1; p <= total; p++) { doc.setPage(p); pied(doc, W, H, M, st, p, total); }
    ajouterTagWorlfinity(doc);
    const nomFichier = nomFichierReleve(classe, salle, periode);
    if (mode === "print") w.location.href = URL.createObjectURL(doc.output("blob"));
    else doc.save(nomFichier + ".pdf");
    return { ok: true, nomFichier, feuille: feuille.nom };
  } catch (er) {
    if (w) w.close();
    throw er;
  }
}
