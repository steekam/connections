import { aboutDate, exactDate } from '@tawi/domain'
import { bornIn, labelled, treeOf, type People } from './helpers'

/** Synthetic people only. Names are written as families write them, with their accents. */
const PEOPLE: People = {
  // Kikuyu, Meru
  wanjiru: { given: 'Wanjirũ', family: 'Kamau', birth: exactDate(1962), clan: 'Anjirũ' },
  wanjiku: { given: 'Wanjikũ', family: 'Chege' },
  nduta: { given: 'Ndũta', family: 'Gĩtau' },
  muthoni: { given: 'Mũthoni', family: 'Mwangi' },
  nganga: { given: "Ng'ang'a", family: 'Njoroge', birth: aboutDate(1940) },
  mucai: { given: 'Mũcai', family: 'Karĩũki' },
  wairimu: { given: 'Wairĩmũ', family: 'Mbugua' },
  nyambura: { given: 'Nyambura', family: 'Macharia' },
  njoki: { given: 'Njoki', family: 'Waithaka' },
  mwende: { given: 'Mwende', family: 'Mutua' },
  kamauWa: { given: 'Kamau wa Njoroge' },
  njeri: { given: 'Njeri', family: 'Wambũi', baptismal: 'Margaret' },
  // Luo, Luhya
  ochieng: { given: 'Ochieng', family: 'Odhiambo', birth: exactDate(1955) },
  akinyi: { given: 'Akinyi', family: 'Atieno' },
  owuor: { given: 'Owuor', family: 'Ouma' },
  achieng: { given: "Achieng'", family: 'Onyango' },
  nyongo: { given: 'Anyang', family: "Nyong'o" },
  okoth: { given: 'Okoth', family: 'Were', nickname: 'Oko' },
  wekesa: { given: 'Wekesa', family: 'Barasa' },
  shikuku: { given: 'Nafula', family: 'Shikuku' },
  // Kalenjin, Maasai
  kipchoge: { given: 'Kipchoge', family: 'Cheruiyot' },
  chepkoech: { given: 'Chepkoech', family: 'Jelagat' },
  kosgei: { given: 'Kiprotich arap Kosgei' },
  langat: { given: 'Chebet', family: "Lang'at" },
  ntimama: { given: 'William', family: 'ole Ntimama' },
  // Swahili, Somali
  fatuma: { given: 'Fatuma', family: 'Mwinyi' },
  mohamed: { given: 'Mohamed', family: 'Abdalla' },
  mwanaisha: { given: 'Mwanaisha', family: 'Bakari' },
  juma: { given: 'Juma', family: 'Omari', birth: exactDate(1980) },
  zawadi: { given: 'Zawadi', family: 'Hamisi' },
  axmed: { given: 'Axmed', family: 'Warsame' },
  aadan: { given: 'Aadan', family: 'Cabdi' },
  // Yoruba
  omolara: { given: 'Ọmọlará', family: 'Adébáyọ̀' },
  seun: { given: 'Olúwaṣeun', family: 'Ọbáfẹ́mi' },
  folasade: { given: 'Fọláṣadé', family: 'Ògúnlẹ́yẹ' },
  babatunde: { given: 'Babátúndé', family: 'Fáṣọlá' },
  // Igbo
  chukwuemeka: { given: 'Chukwuemeka', family: 'Okonkwo' },
  ngozi: { given: 'Ngọzi', family: 'Nwachukwu' },
  uchenna: { given: 'Ụchẹnna', family: 'Ịfeanyị' },
  // Hausa
  danjuma: { given: 'Aishatu', family: 'Ɗanjuma' },
  bello: { given: 'Maryam', family: 'Ɓello' },
  kaura: { given: 'Abubakar', family: 'Ƙaura' },
  // Akan, Ewe
  kwame: { given: 'Kwame', family: 'Nkrumah' },
  akosua: { given: 'Akosua', family: 'Ɔsɛi' },
  kwasi: { given: 'Kwasi', family: 'Owusu' },
  adwoa: { given: 'Adwoa', family: 'Mensah' },
  kodzo: { given: 'Eli', family: 'Aƒedzi' },
  // Francophone West Africa
  ouattara: { given: 'Mamadou', family: 'Ouattara' },
  diallo: { given: 'Aïssatou', family: 'Diallo' },
  djibril: { given: 'Djibril', family: 'Ndiaye' },
  // Ethiopian script
  abebe: { given: 'አበበ', family: 'Bikila' },
  // European
  catherine: { given: 'Catherine', family: 'Smith' },
  obrien: { given: 'Stephen', family: "O'Brien" },
  jose: { given: 'José', family: 'García' },
  muller: { given: 'Jürgen', family: 'Müller' },
  annemarie: { given: 'Anne-Marie', family: 'Lefèvre' },
  soren: { given: 'Søren', family: 'Kierkegaard' },
  lukasz: { given: 'Łukasz', family: 'Wójcik' },
  christopher: { given: 'Christopher', family: 'Phillips' },
  vandermerwe: { given: 'Pieter', family: 'van der Merwe' },
  macdonald: { given: 'Flora', family: 'MacDonald' },
  elizabeth: { given: 'Elizabeth', family: 'Wanyonyi', nickname: 'Liz' },
  // Asian
  nguyen: { given: 'Văn Minh', family: 'Nguyễn' },
  zhang: { given: 'Wei', family: 'Zhang' },
  lee: { given: 'Ji-woo', family: 'Lee' },
  park: { given: 'Seo-yeon', family: 'Park' },
  chaudhary: { given: 'Priya', family: 'Chaudhary' },
  tanaka: { given: 'Hiroshi', family: 'Tanaka' },
  siddiqui: { given: 'Abdul Rahman', family: 'Siddiqui' },
  maiden: { given: 'Grace', family: 'Otieno', maiden: 'Wafula' },
  // A household, for relative names
  baraka: { given: 'Baraka', family: 'Simiyu' },
  neema: { given: 'Neema' },
}

export const corpus = () => {
  const builder = treeOf(PEOPLE)
  const { people } = builder.build()
  builder.link(people['neema']!, people['baraka']!)
  const fixture = builder.build()
  const state = bornIn(fixture.state, people['wanjiru']!, ['Gatũndũ', 'Kiambu', 'Kenya'])
  return { state, people: fixture.people, ...labelled(state, fixture.people) }
}
