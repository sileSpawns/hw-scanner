// Seriile Hot Wheels din afara mainline-ului incluse în bază, cu paginile lor de pe Hot Wheels Wiki.
// „tier” = cât de căutată e în general linia (chase-urile sunt marcate separat, pe fiecare mașină):
//   premium     – metal/metal, roți de cauciuc (Real Riders), preț de raft mai mare
//   collector   – vândute doar online / în ediție limitată (RLC, Elite 64)
//   other       – linii ieftine sau pentru copii, utile doar pentru recunoaștere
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
  { id: "ce", name: "Collector Edition", tier: "other", pageFor: (y) => `${y} Collector Edition`,
    about: "Ediții speciale (oferte prin poștă, evenimente, magazine anume)." },
];

export const pageFile = (page) => page.replace(/[^\w]+/g, "_") + ".wikitext";
