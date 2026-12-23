// Seriile Hot Wheels din afara mainline-ului incluse în bază, cu paginile lor de pe Hot Wheels Wiki.
// „tier” = cât de căutată e în general linia (chase-urile sunt marcate separat, pe fiecare mașină):
//   premium     – metal/metal, roți de cauciuc (Real Riders), preț de raft mai mare
//   collector   – vândute doar online / în ediție limitată (RLC, Elite 64)
//   other       – linii ieftine sau pentru copii, utile doar pentru recunoaștere
// „from” = primul an inclus (liniile de masă doar din ultimii 3 ani, ca baza să rămână mică)
export const LINES = [
  { id: "cc", name: "Car Culture", tier: "premium", pageFor: (y) => `${y} Car Culture`,
    about: "Seturi tematice de 5 mașini (fiecare set e un „mix”). Din fiecare set există o mașină CHASE numerotată „0/5”, cu vopsea/decor diferit, în cantitate foarte mică." },
  { id: "tt", name: "Team Transport", tier: "premium", pageFor: (y) => `${y} Car Culture: Team Transport`,
    about: "Mașină premium + camion/transportor, în cutie. Se cumpără mult pentru camioane." },
  { id: "c2", name: "Car Culture 2-Pack", tier: "premium", pageFor: (y) => `${y} Car Culture 2-Packs`,
    about: "Câte două mașini premium pe aceeași temă." },
  { id: "bv", name: "Boulevard", tier: "premium", pageFor: (y) => `${y} Hot Wheels Boulevard`,
    about: "Mașini premium individuale, numerotate în colecția Boulevard." },
  { id: "pc", name: "Pop Culture", tier: "premium", pageFor: (y) => `${y} Pop Culture`,
    about: "Premium cu licențe (filme, seriale, mărci)." },
  { id: "ff", name: "Fast & Furious Premium", tier: "premium", pageFor: (y) => `${y} Fast & Furious Premium Series`,
    about: "Mașinile din filmele Fast & Furious, varianta premium (metal/metal, Real Riders)." },
  { id: "mm", name: "Mystery Models", tier: "other", pageFor: (y) => `${y} Mystery Models`,
    about: "Mașini în pungă sigilată (nu știi ce e înăuntru); serii de 12." },
  { id: "mt", name: "Monster Trucks", tier: "other", pageFor: (y) => `${y} Hot Wheels Monster Trucks`,
    about: "Monster trucks 1:64. În fiecare mix există o variantă TREASURE HUNT." },
  { id: "rlc", name: "Red Line Club (RLC)", tier: "collector", pageFor: (y) => `${y} HWC/RLC Releases`,
    about: "Exclusivități vândute doar pe HotWheelsCollectors.com, în tiraj numerotat (câteva mii); unele au CHASE cromat numerotat. Nu ajung în magazine." },
  { id: "e64", name: "Elite 64", tier: "collector", page: "Elite 64",
    about: "Scară reală 1:64, foarte detaliate, doar online (≈20 USD bucata)." },
  { id: "f1", name: "Formula One Collection", tier: "premium", pageFor: (y) => `${y} Formula One Collection`,
    about: "Monoposturile F1 ale echipelor din sezon (licență oficială), pe cartonaș propriu. Se caută mult în Europa." },
  { id: "rc", name: "Racing Culture", tier: "premium", pageFor: (y) => `${y} Racing Culture`,
    about: "Linie premium nouă (2027) cu mașini de curse; seturi tematice, ca la Car Culture." },
  { id: "p5", from: 2025, name: "5-Pack", tier: "other", pageFor: (y) => `${y} 5-Packs`,
    about: "Pachete de câte 5 mașini pe o temă (common cars). Unele modele/culori apar doar în pachetele de 5." },
  { id: "mp", from: 2025, name: "Multi-Pack Exclusives", tier: "other", pageFor: (y) => `${y} Multi-Pack Exclusives`,
    about: "Mașini care apar doar în pachetele mari (9, 10, 20 de mașini) sau în cadouri de sezon." },
  { id: "cs", from: 2025, name: "Color Shifters", tier: "other", pageFor: (y) => `${y} Color Shifters`,
    about: "Își schimbă culoarea în apă caldă/rece. Pentru copii, ieftine." },
  { id: "rv", from: 2025, name: "RacerVerse", tier: "other", pageFor: (y) => `${y} Hot Wheels RacerVerse`,
    about: "Personaje (Disney, Pixar, Marvel, Star Wars…) transformate în mașini." },
  { id: "ce", name: "Collector Edition", tier: "other", pageFor: (y) => `${y} Collector Edition`,
    about: "Ediții speciale (oferte prin poștă, evenimente, magazine anume)." },
];

export const pageFile = (page) => page.replace(/[^\w]+/g, "_") + ".wikitext";
