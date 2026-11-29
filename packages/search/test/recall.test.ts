import { describe, expect, it } from 'vitest'
import { corpus } from './corpus'

/** [what the user types, label of the person they mean] */
type Case = readonly [query: string, person: string]

const CASES: Record<string, Case[]> = {
  Kikuyu: [
    ['Wanjiru', 'wanjiru'],
    ['wanjirũ', 'wanjiru'],
    ['Wanjiro', 'wanjiru'],
    ['Uanjiru', 'wanjiru'],
    ['Wanjru', 'wanjiru'],
    ['Wnajiru', 'wanjiru'],
    ['Shiru', 'wanjiru'],
    ['Ciku', 'wanjiku'],
    ['Nduta', 'nduta'],
    ['Gitau', 'nduta'],
    ['Muthoni', 'muthoni'],
    ['Muthony', 'muthoni'],
    ['Mangi', 'muthoni'],
    ['Muangi', 'muthoni'],
    ["Ng'ang'a", 'nganga'],
    ['Nganga', 'nganga'],
    ['Ng’ang’a Njoroge', 'nganga'],
    ['Njorogi', 'nganga'],
    ['Muchai', 'mucai'],
    ['Mushai', 'mucai'],
    ['Kariuki', 'mucai'],
    ['Kariuky', 'mucai'],
    ['Wairimu', 'wairimu'],
    ['Mbogua', 'wairimu'],
    ['Niambura', 'nyambura'],
    ['Masharia', 'nyambura'],
    ['Waithaka', 'njoki'],
    ['Muende', 'mwende'],
    ['Kamau wa Njoroge', 'kamauWa'],
    ['Kamau Njoroge', 'kamauWa'],
    ['Wanjoroge', 'kamauWa'],
    ['Margaret', 'njeri'],
    ['Maggie', 'njeri'],
  ],
  'Luo and Luhya': [
    ['Ochieng', 'ochieng'],
    ['Ocheing', 'ochieng'],
    ['Ochien', 'ochieng'],
    ['Oshieng', 'ochieng'],
    ['Odiambo', 'ochieng'],
    ['Odhiambo Ochieng', 'ochieng'],
    ['Akiny', 'akinyi'],
    ['Atyeno', 'akinyi'],
    ['Owour', 'owuor'],
    ['Achieng', 'achieng'],
    ['Nyongo', 'nyongo'],
    ['Oko', 'okoth'],
    ['Wekessa', 'wekesa'],
    ['Balasa', 'wekesa'],
    ['Sikuku', 'shikuku'],
  ],
  'Kalenjin and Maasai': [
    ['Kipchoge', 'kipchoge'],
    ['Kipchoge Cheruiyot', 'kipchoge'],
    ['Cheruyot', 'kipchoge'],
    ['Chepkoech', 'chepkoech'],
    ['Chepkoec', 'chepkoech'],
    ['Jeragat', 'chepkoech'],
    ['arap Kosgei', 'kosgei'],
    ['Kiprotich Kosgey', 'kosgei'],
    ['Langat', 'langat'],
    ['Ntimama', 'ntimama'],
    ['Bill Ntimama', 'ntimama'],
  ],
  'Swahili and Somali': [
    ['Fatma', 'fatuma'],
    ['Fatumah', 'fatuma'],
    ['Muhammad', 'mohamed'],
    ['Mohammed Abdallah', 'mohamed'],
    ['Manaisha', 'mwanaisha'],
    ['Mwanaisha Abubakar', 'mwanaisha'],
    ['Umar', 'juma'],
    ['Zawad', 'zawadi'],
    ['Ahmed', 'axmed'],
    ['Adan', 'aadan'],
  ],
  Yoruba: [
    ['Omolara', 'omolara'],
    ['Ọmọlará', 'omolara'],
    ['Adebayo', 'omolara'],
    ['Oluwaseun', 'seun'],
    ['Oluwasheun Obafemi', 'seun'],
    ['Folasade Ogunleye', 'folasade'],
    ['Folashade', 'folasade'],
    ['Babatunde Fashola', 'babatunde'],
  ],
  'Igbo and Hausa': [
    ['Chukwuemeka', 'chukwuemeka'],
    ['Chukuemeka', 'chukwuemeka'],
    ['Okonkwo', 'chukwuemeka'],
    ['Ngozi', 'ngozi'],
    ['Uchenna', 'uchenna'],
    ['Ifeanyi', 'uchenna'],
    ['Danjuma', 'danjuma'],
    ['Aisha Danjuma', 'danjuma'],
    ['Bello', 'bello'],
    ['Mariam Belo', 'bello'],
    ['Kaura', 'kaura'],
    ['Boubacar', 'kaura'],
  ],
  'Akan, Ewe and francophone West Africa': [
    ['Kwame', 'kwame'],
    ['Kuame Nkrumah', 'kwame'],
    ['Nkruma', 'kwame'],
    ['Osei', 'akosua'],
    ['Akos', 'akosua'],
    ['Kwesi', 'kwasi'],
    ['Adjoa', 'adwoa'],
    ['Afedzi', 'kodzo'],
    ['Wattara', 'ouattara'],
    ['Mamadu', 'ouattara'],
    ['Aissatou', 'diallo'],
    ['Dialo', 'diallo'],
    ['Jibril', 'djibril'],
  ],
  European: [
    ['Katherine', 'catherine'],
    ['Cathrine Smyth', 'catherine'],
    ['Schmidt', 'catherine'],
    ['Obrien', 'obrien'],
    ["O'Brian", 'obrien'],
    ['O Brien', 'obrien'],
    ['Steven', 'obrien'],
    ['Jose Garcia', 'jose'],
    ['Jurgen Muller', 'muller'],
    ['Mueller', 'muller'],
    ['Anne Marie', 'annemarie'],
    ['Annemarie Lefevre', 'annemarie'],
    ['Soren', 'soren'],
    ['Lukasz Wojcik', 'lukasz'],
    ['Cristofer Philips', 'christopher'],
    ['Vandermerwe', 'vandermerwe'],
    ['van der Merwe', 'vandermerwe'],
    ['Mac Donald', 'macdonald'],
    ['Betty', 'elizabeth'],
    ['Elisabeth', 'elizabeth'],
  ],
  Asian: [
    ['Nguyen', 'nguyen'],
    ['Nguyen Van Minh', 'nguyen'],
    ['Chang', 'zhang'],
    ['Cheung Wei', 'zhang'],
    ['Li', 'lee'],
    ['Jiwoo', 'lee'],
    ['Pak', 'park'],
    ['Chowdhury', 'chaudhary'],
    ['Tanakka', 'tanaka'],
    ['Hirosi', 'tanaka'],
    ['Abdulrahman', 'siddiqui'],
    ['Sidiqui', 'siddiqui'],
  ],
  'Other details': [
    ['Wafula', 'maiden'],
    ['Anjiru', 'wanjiru'],
    ['Wanjiru 1962', 'wanjiru'],
    ['Kamau born 1962', 'wanjiru'],
    ['Wanjiru Gatundu', 'wanjiru'],
    ['Wanjiru Kiambu', 'wanjiru'],
    ["Ng'ang'a 1940", 'nganga'],
    ["Ng'ang'a 1943", 'nganga'],
    ['Ochieng 1950s', 'ochieng'],
    ['Mzee Ochieng', 'ochieng'],
    ['Mama Wanjiru', 'wanjiru'],
    ['Neema daughter of Baraka', 'neema'],
    ['Neema Baraka', 'neema'],
    ['አበበ', 'abebe'],
    ['Wanj', 'wanjiru'],
    ['Kip', 'kipchoge'],
    ['Chukwu', 'chukwuemeka'],
  ],
}

const { labels } = corpus()

describe('recall of spelling variants', () => {
  it('has at least 60 cases', () => {
    expect(Object.values(CASES).flat().length).toBeGreaterThanOrEqual(60)
  })

  for (const [family, cases] of Object.entries(CASES)) {
    describe(family, () => {
      it.each(cases)('%s finds %s', (query, person) => {
        expect(labels(query).slice(0, 5)).toContain(person)
      })
    })
  }
})

describe('precision', () => {
  it.each(['Xylophone', 'Qqqq', '', '   ', "'", '1700'])('%j finds nobody', (query) => {
    expect(labels(query)).toEqual([])
  })

  it('does not return a household for a parent name alone', () => {
    expect(labels('Baraka')).not.toContain('neema')
  })

  it('keeps different names apart', () => {
    expect(labels('Magdalene')).not.toContain('njeri')
  })
})
