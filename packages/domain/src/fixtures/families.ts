import { aboutDate, beforeDate, betweenDates, exactDate } from '../dates'
import { familyBuilder, type Fixture } from './builder'

/**
 * Ochieng and his three wives (use-cases §1). Customary marriages ranked 1–3, one only
 * "about 1952". Each wife has her own children. Otieno (a son of the first wife) also has Brian
 * with Adhiambo, whom he never married: a parent link with no union.
 */
export const polygamousFamily = (): Fixture => {
  const b = familyBuilder('Ochieng family', 101)
  const ochieng = b.person(
    'ochieng',
    { given: 'Ochieng', family: 'Odhiambo' },
    {
      sex: 'male',
      birth: aboutDate(1920),
      death: exactDate(1998),
      clan: 'Kakello',
    },
  )
  const wives = [
    b.person(
      'akoth',
      { given: 'Akoth' },
      { sex: 'female', birth: aboutDate(1928), death: exactDate(2004) },
    ),
    b.person('anyango', { given: 'Anyango' }, { sex: 'female', birth: exactDate(1933) }),
    b.person(
      'awino',
      { given: 'Awino', baptismal: 'Mary' },
      { sex: 'female', birth: exactDate(1938, 4) },
    ),
  ] as const
  const starts = [exactDate(1947), aboutDate(1952), betweenDates({ y: 1957 }, { y: 1959 })]
  const unions = wives.map((wife, i) =>
    b.union(`wife${i + 1}`, ochieng, wife, {
      kind: 'marriage-customary',
      status: 'widowed',
      rankForA: i + 1,
      ...(starts[i] ? { start: starts[i] } : {}),
    }),
  )
  const children: [string, string, 'male' | 'female', number][][] = [
    [
      ['otieno', 'Otieno', 'male', 1949],
      ['atieno', 'Atieno', 'female', 1951],
      ['odhiambo', 'Odhiambo', 'male', 1954],
    ],
    [
      ['omondi', 'Omondi', 'male', 1953],
      ['achieng', 'Achieng', 'female', 1956],
      ['owino', 'Owino', 'male', 1960],
      ['akinyi', 'Akinyi', 'female', 1963],
    ],
    [
      ['ouma', 'Ouma', 'male', 1959],
      ['adongo', 'Adongo', 'female', 1962],
      ['okoth', 'Okoth', 'male', 1966],
    ],
  ]
  children.forEach((group, i) => {
    const union = unions[i]
    if (!union) return
    for (const [label, given, sex, year] of group) {
      const child = b.person(
        label,
        { given, family: 'Ochieng' },
        { sex, birth: exactDate(year), clan: 'Kakello' },
      )
      b.childOf(child, union)
    }
  })
  const otieno = b.build().people['otieno']
  const adhiambo = b.person(
    'adhiambo',
    { given: 'Adhiambo', family: 'Were' },
    { sex: 'female', birth: aboutDate(1970) },
  )
  const brian = b.person(
    'brian',
    { given: 'Brian', family: 'Otieno' },
    { sex: 'male', birth: exactDate(2000, 6, 14) },
  )
  if (otieno) b.link(brian, otieno)
  b.link(brian, adhiambo)
  return b.build()
}

/**
 * Akinyi was adopted by her aunt Nafula and Nafula's husband Wekesa. Her birth mother, Mary, is
 * also recorded as a biological parent (use-cases §1).
 */
export const adoptionFamily = (): Fixture => {
  const b = familyBuilder('Wekesa family', 202)
  const grandma = b.person(
    'grandma',
    { given: 'Nekesa' },
    { sex: 'female', birth: aboutDate(1935), death: exactDate(2010) },
  )
  const nafula = b.person(
    'nafula',
    { given: 'Nafula', family: 'Wekesa', maiden: 'Simiyu' },
    { sex: 'female', birth: exactDate(1962) },
  )
  const mary = b.person(
    'mary',
    { given: 'Mary', family: 'Simiyu' },
    { sex: 'female', birth: exactDate(1968) },
  )
  const wekesa = b.person(
    'wekesa',
    { given: 'Wekesa', family: 'Barasa' },
    { sex: 'male', birth: exactDate(1960) },
  )
  b.link(nafula, grandma)
  b.link(mary, grandma)
  const marriage = b.union('marriage', wekesa, nafula, {
    kind: 'marriage-civil',
    status: 'ongoing',
    start: exactDate(1985),
  })
  const akinyi = b.person(
    'akinyi',
    { given: 'Akinyi', family: 'Wekesa' },
    { sex: 'female', birth: exactDate(1990, 2, 3) },
  )
  b.childOf(akinyi, marriage, 'adopted')
  b.link(akinyi, mary, 'biological')
  const sifuna = b.person(
    'sifuna',
    { given: 'Sifuna', family: 'Wekesa' },
    { sex: 'male', birth: exactDate(1988) },
  )
  b.childOf(sifuna, marriage)
  return b.build()
}

/**
 * Great-grandmother Wangari's father is unknown, and so is the father of her brother Kariuki.
 * They share one placeholder father (brief 13), so they count as full siblings. Their mother is
 * known only as "before 1900".
 */
export const unknownFatherFamily = (): Fixture => {
  const b = familyBuilder('Wangari family', 303)
  const father = b.placeholder('unknownFather', 'male')
  const mother = b.person('wambui', { given: 'Wambui' }, { sex: 'female', birth: beforeDate(1900) })
  const wangari = b.person(
    'wangari',
    { given: 'Wangari' },
    { sex: 'female', birth: aboutDate(1915) },
  )
  const kariuki = b.person('kariuki', { given: 'Kariuki' }, { sex: 'male', birth: aboutDate(1918) })
  for (const child of [wangari, kariuki]) {
    b.link(child, father)
    b.link(child, mother)
  }
  const njoki = b.person(
    'njoki',
    { given: 'Njoki', family: 'Wangari' },
    { sex: 'female', birth: exactDate(1940) },
  )
  b.link(njoki, wangari)
  return b.build()
}

/**
 * Double cousins through co-wives. Kamau's co-wives Wanjiku and Njeri each have a son (Mwangi
 * and Gitau, half-brothers). The sons marry the sisters Akinyi and Atieno. Their children, Baraka
 * and Chebet, are half first cousins through Kamau and full first cousins through the sisters'
 * parents Okello and Auma.
 */
export const doubleCousinsFamily = (): Fixture => {
  const b = familyBuilder('Kamau and Okello families', 404)
  const kamau = b.person(
    'kamau',
    { given: 'Kamau' },
    { sex: 'male', birth: aboutDate(1930), death: exactDate(2001) },
  )
  const wanjiku = b.person(
    'wanjiku',
    { given: 'Wanjiku' },
    { sex: 'female', birth: aboutDate(1935) },
  )
  const njeri = b.person('njeri', { given: 'Njeri' }, { sex: 'female', birth: aboutDate(1940) })
  const u1 = b.union('kamauWanjiku', kamau, wanjiku, {
    kind: 'marriage-customary',
    status: 'widowed',
    rankForA: 1,
  })
  const u2 = b.union('kamauNjeri', kamau, njeri, {
    kind: 'marriage-customary',
    status: 'widowed',
    rankForA: 2,
  })
  const mwangi = b.person(
    'mwangi',
    { given: 'Mwangi', family: 'Kamau' },
    { sex: 'male', birth: exactDate(1958) },
  )
  const gitau = b.person(
    'gitau',
    { given: 'Gitau', family: 'Kamau' },
    { sex: 'male', birth: exactDate(1962) },
  )
  b.childOf(mwangi, u1)
  b.childOf(gitau, u2)
  const okello = b.person('okello', { given: 'Okello' }, { sex: 'male', birth: aboutDate(1932) })
  const auma = b.person('auma', { given: 'Auma' }, { sex: 'female', birth: aboutDate(1936) })
  const okelloAuma = b.union('okelloAuma', okello, auma, {
    kind: 'marriage-religious',
    status: 'ongoing',
  })
  const akinyi = b.person(
    'akinyi',
    { given: 'Akinyi', family: 'Okello' },
    { sex: 'female', birth: exactDate(1960) },
  )
  const atieno = b.person(
    'atieno',
    { given: 'Atieno', family: 'Okello' },
    { sex: 'female', birth: exactDate(1964) },
  )
  b.childOf(akinyi, okelloAuma)
  b.childOf(atieno, okelloAuma)
  const m1 = b.union('mwangiAkinyi', mwangi, akinyi, { kind: 'marriage-civil', status: 'ongoing' })
  const m2 = b.union('gitauAtieno', gitau, atieno, { kind: 'marriage-civil', status: 'ongoing' })
  const baraka = b.person(
    'baraka',
    { given: 'Baraka', family: 'Mwangi' },
    { sex: 'male', birth: exactDate(1985) },
  )
  const chebet = b.person(
    'chebet',
    { given: 'Chebet', family: 'Gitau' },
    { sex: 'female', birth: exactDate(1988) },
  )
  b.childOf(baraka, m1)
  b.childOf(chebet, m2)
  return b.build()
}

/**
 * The test family of domain-model §6.6, for the relationship finder's golden tests. Kamau has
 * two wives, Wanjiku and Njeri; Njeri also has Grace with Peter. Tumaini is adopted by Neema.
 */
export const kamauGoldenFamily = (): Fixture => {
  const b = familyBuilder('Kamau family', 505)
  const kamau = b.person(
    'kamau',
    { given: 'Kamau' },
    { sex: 'male', birth: aboutDate(1925), death: exactDate(1995) },
  )
  const wanjiku = b.person(
    'wanjiku',
    { given: 'Wanjiku' },
    { sex: 'female', birth: aboutDate(1930) },
  )
  const njeri = b.person('njeri', { given: 'Njeri' }, { sex: 'female', birth: aboutDate(1935) })
  const peter = b.person('peter', { given: 'Peter' }, { sex: 'male', birth: aboutDate(1933) })
  const u1 = b.union('kamauWanjiku', kamau, wanjiku, {
    kind: 'marriage-customary',
    status: 'widowed',
    rankForA: 1,
  })
  const u2 = b.union('kamauNjeri', kamau, njeri, {
    kind: 'marriage-customary',
    status: 'widowed',
    rankForA: 2,
  })
  const mwangi = b.person('mwangi', { given: 'Mwangi' }, { sex: 'male', birth: exactDate(1950) })
  const wairimu = b.person(
    'wairimu',
    { given: 'Wairimu' },
    { sex: 'female', birth: exactDate(1953) },
  )
  const otieno = b.person('otieno', { given: 'Otieno' }, { sex: 'male', birth: exactDate(1956) })
  const grace = b.person('grace', { given: 'Grace' }, { sex: 'female', birth: exactDate(1960) })
  b.childOf(mwangi, u1)
  b.childOf(wairimu, u1)
  b.childOf(otieno, u2)
  b.link(grace, njeri)
  b.link(grace, peter)
  const akinyi = b.person('akinyi', { given: 'Akinyi' }, { sex: 'female', birth: exactDate(1952) })
  const juma = b.person('juma', { given: 'Juma' }, { sex: 'male', birth: exactDate(1950) })
  const halima = b.person('halima', { given: 'Halima' }, { sex: 'female', birth: exactDate(1958) })
  const m1 = b.union('mwangiAkinyi', mwangi, akinyi, { kind: 'marriage-civil', status: 'ongoing' })
  const m2 = b.union('wairimuJuma', wairimu, juma, {
    kind: 'marriage-religious',
    status: 'ongoing',
  })
  const m3 = b.union('otienoHalima', otieno, halima, { kind: 'marriage-civil', status: 'ongoing' })
  const baraka = b.person('baraka', { given: 'Baraka' }, { sex: 'male', birth: exactDate(1975) })
  const chebet = b.person('chebet', { given: 'Chebet' }, { sex: 'female', birth: exactDate(1980) })
  const neema = b.person('neema', { given: 'Neema' }, { sex: 'female', birth: exactDate(1978) })
  b.childOf(baraka, m1)
  b.childOf(chebet, m3)
  b.childOf(neema, m2)
  const zawadi = b.person('zawadi', { given: 'Zawadi' }, { sex: 'female', birth: exactDate(2002) })
  b.link(zawadi, baraka)
  const tumaini = b.person('tumaini', { given: 'Tumaini' }, { sex: 'male', birth: exactDate(2008) })
  b.link(tumaini, neema, 'adopted')
  return b.build()
}

/**
 * Njambi was widowed (Kimani died 1980) and remarried Kariuki. She has children from both
 * marriages, and Kariuki brought a daughter from an earlier divorce: half- and step-siblings.
 */
export const remarriedWidowFamily = (): Fixture => {
  const b = familyBuilder('Njambi family', 606)
  const njambi = b.person(
    'njambi',
    { given: 'Njambi', family: 'Kariuki', maiden: 'Mugo' },
    {
      sex: 'female',
      birth: exactDate(1948),
      otherNames: [{ input: { given: 'Njambi', family: 'Kimani' }, kind: 'married' }],
    },
  )
  const kimani = b.person(
    'kimani',
    { given: 'Kimani' },
    { sex: 'male', birth: exactDate(1944), death: exactDate(1980, 7) },
  )
  const kariuki = b.person('kariuki', { given: 'Kariuki' }, { sex: 'male', birth: exactDate(1945) })
  const wanjiru = b.person(
    'wanjiru',
    { given: 'Wanjiru' },
    { sex: 'female', birth: exactDate(1947) },
  )
  const first = b.union('first', njambi, kimani, {
    kind: 'marriage-civil',
    status: 'widowed',
    start: exactDate(1968),
    end: exactDate(1980, 7),
  })
  const second = b.union('second', njambi, kariuki, {
    kind: 'marriage-civil',
    status: 'ongoing',
    start: exactDate(1983),
  })
  const earlier = b.union('earlier', kariuki, wanjiru, {
    kind: 'marriage-civil',
    status: 'divorced',
    start: exactDate(1970),
    end: exactDate(1978),
  })
  const kamande = b.person('kamande', { given: 'Kamande' }, { sex: 'male', birth: exactDate(1970) })
  const wambui = b.person('wambui', { given: 'Wambui' }, { sex: 'female', birth: exactDate(1975) })
  const muthoni = b.person(
    'muthoni',
    { given: 'Muthoni' },
    { sex: 'female', birth: exactDate(1985) },
  )
  const nyambura = b.person(
    'nyambura',
    { given: 'Nyambura' },
    { sex: 'female', birth: exactDate(1972) },
  )
  b.childOf(kamande, first)
  b.childOf(wambui, first)
  b.childOf(muthoni, second)
  b.childOf(nyambura, earlier)
  b.link(nyambura, njambi, 'step')
  return b.build()
}

/** Every hand-built family, by name. */
export const handBuiltFamilies = {
  polygamous: polygamousFamily,
  adoption: adoptionFamily,
  unknownFather: unknownFatherFamily,
  doubleCousins: doubleCousinsFamily,
  kamauGolden: kamauGoldenFamily,
  remarriedWidow: remarriedWidowFamily,
} as const
