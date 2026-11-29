/**
 * Names that people treat as the same name although no spelling rule connects them. Each line is
 * one cluster of folded spellings (no accents, no apostrophes). A word may sit in two clusters.
 * Keep different names apart (Margaret is not Magdalene). Community review per language is
 * welcome; see ../README.md.
 */
const CLUSTERS: readonly string[] = [
  // Christian and baptismal names: English, Swahili, Kikuyu, Luo, French, Portuguese, Spanish
  'john johnny jack jon jean joao juan johannes johann yohana yohanes yohanna johana ioannis ' +
    'ian sean hans ivan',
  'mary maria marie mariam mariamu miriam mariama maryam meriem',
  'joseph joe joey josef yosefu josephu yusuf yusufu yusuph yousef youssef giuseppe jose',
  'peter pete petro petero pierre pedro pita petrus',
  'paul paulo paulu pablo pauli',
  'james jim jimmy jacob yakobo yakubu jacques jaime tiago yaqub yakub',
  'elizabeth elisabeth elizabeti elisabeti elizabetha betty beth liz lizzy eliza isabel isabella',
  'margaret margret maggie peggy meg margarita marguerite magreta',
  'william bill billy will willie liam wilhelm guillaume wiliamu',
  'catherine katherine catharine kathryn kate katie cathy kathy katerina katarina catalina katrin',
  'david dave daudi davidi dawit dauda daoud dawud',
  'moses mose musa moise moshe mussa',
  'abraham abrahamu ibrahim ibrahimu brahim ibraheem ebrahim iburahimu',
  'solomon sulemani suleiman suleman sulaiman sulaimon soliman salomon solomoni',
  'stephen steven steve stefano stefan etienne estefano stephano',
  'andrew andy andrea andreas andre anderea',
  'michael mike mikaeli michel miguel mikhail',
  'thomas tom tommy tomas tomaso',
  'matthew matt mathayo mateo mathieu matheo',
  'mark marko marc marcus marco',
  'luke luka lucas luc',
  'philip phillip filipo philippe felipe',
  'samuel sam sammy samweli samueli samwel',
  'daniel dan danny danieli',
  'anthony tony antony antoni antonio antoine antonia',
  'richard rick dick ricardo',
  'robert bob bobby rob roberto',
  'henry harry henri enrique heinrich',
  'charles charlie carlos karl carl',
  'george georges jorge giorgio georgi',
  'francis frank francisco francois fransis',
  'esther esta ester eseza',
  'ruth ruthu ruthi',
  'hannah hanna anna ann anne annie hana ana',
  'rebecca rebeka rebekah becky',
  'rachel raheli rakel',
  'sarah sara sera saraha',
  'agnes agnetta anyesi agneta',
  'jane jeanne janet jenny',
  'monica monika monique',
  'lucy lucia lusia lucie',
  'teresa theresa therese tereza',
  'christine christina tina kristina christiana',
  'priscilla priscila prisila',
  'dorcas dorka dorkas',
  'salome salume',
  // Muslim names: Arabic, Swahili, Hausa, Somali, Wolof and French spellings
  'muhammad mohammed mohamed muhamed mohammad muhammed mahamed maxamed mamadou mohamadi mamman',
  'ahmed ahmad amadu amadou hamadi ahmadi axmed',
  'fatima fatuma fatma faduma fadumo fatou fatimah fatimat fatimo fatumata fatoumata',
  'aisha asha ayesha aishat aishatu aissatou aicha',
  'khadija hadija khadijah kadija hadiza khadijat kadiatou',
  'amina aminah aminat aminata aamina',
  'zainab zeinab zaynab zenabu zainabu zenab',
  'halima halimah halimatu xalimo',
  'abdullah abdallah abdalla abdullahi abdulai cabdullahi',
  'hassan hasan hasani xasan lassana alhassan',
  'hussein husein hussain husseini xuseen ousseini alhussein',
  'omar umar omari umaru oumar cumar',
  'ali aliyu alii cali',
  'usman osman othman uthman ousmane cusman',
  'abubakar abubakari boubacar aboubacar abubaker bakari bukar',
  'ismail ismaili ismaila smaila ismael',
  'idris idrisa idrissa idrissu',
  // Akan day names (Twi, Fante)
  'kwasi kwesi akwasi quasi',
  'kwadwo kojo kodjo cudjoe jojo kwadjo',
  'kwabena kobina kobena kobby ebo',
  'kwaku kweku kuuku',
  'yaw yao ekow',
  'kofi koffi fiifi',
  'kwame kwamena ato',
  'akosua esi akos',
  'adwoa adjoa ajoa adjua',
  'abena abenaa araba',
  'akua ekua kukua',
  'afua efua afia',
  'ama amma amba',
  // Kikuyu and other Kenyan pet names
  'wanjiru ciru shiru shiro ciiru',
  'wanjiku ciku shiku shikoh ciiku',
  'njeri jeri',
  // Chinese, Korean, Vietnamese and South-East Asian surname romanisations
  'zhang chang cheung chong teo teoh truong jang',
  'li lee lie yi rhee ri ly',
  'wang wong ong vuong',
  'chen chan tan chin tran jin',
  'huang wong ng oei ooi hoang hwang',
  'liu lau liew low luu yoo yu',
  'yang yeung yeo yong duong',
  'wu ng goh woo ngo',
  'zhao chao chiu teoh trieu cho',
  'xu hsu hui koh tsui seo suh',
  'zhou chou chow chau joo chu',
  'sun suen son ton',
  'lin lam lim ling im',
  'he ho ha',
  'gao ko kao go',
  'guo kwok kuo quach kwek',
  'zheng cheng trinh chung jeong jung',
  'park pak bak',
  'choi choe tsoi',
  'kim gim',
  'nguyen nguyn nyugen',
  // South Asian
  'mohan mohun',
  'chaudhary chowdhury choudhury chaudhry',
  'singh sing',
]

const IDS = new Map<string, string[]>()
CLUSTERS.forEach((cluster, index) => {
  for (const form of new Set(cluster.split(' '))) {
    const ids = IDS.get(form)
    if (ids) ids.push(String(index))
    else IDS.set(form, [String(index)])
  }
})

/** The clusters a folded word belongs to; empty for most words. */
export const aliasIds = (word: string): readonly string[] => IDS.get(word) ?? []
