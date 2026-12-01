// BCS preliminary marks distribution (200 marks). PSC has announced no change since the last BCS.
// Bangla and English are each split into language/grammar and literature, because they are studied separately.
// Only the weekly full model test follows this distribution; coaching topic/subject exams use their own marks.
// If PSC changes the distribution, edit the numbers here (they must add up to PRELIM_TOTAL).

export const PRELIM_TOTAL = 200;
export const PRELIM_MINUTES = 120;

export const BLUEPRINT = [
  { id: "bn-gram", name: "বাংলা ব্যাকরণ", short: "ব্যাকরণ", marks: 15 },
  { id: "bn-lit", name: "বাংলা সাহিত্য", short: "বাং. সাহিত্য", marks: 15 },
  { id: "en-gram", name: "English Grammar", short: "Eng. Gram.", marks: 15 },
  { id: "en-lit", name: "English Literature", short: "Eng. Lit.", marks: 15 },
  { id: "bd", name: "বাংলাদেশ বিষয়াবলি", short: "বাংলাদেশ", marks: 25 },
  { id: "intl", name: "আন্তর্জাতিক বিষয়াবলি", short: "আন্তর্জাতিক", marks: 25 },
  { id: "geo", name: "ভূগোল, পরিবেশ ও দুর্যোগ ব্যবস্থাপনা", short: "ভূগোল", marks: 10 },
  { id: "sci", name: "সাধারণ বিজ্ঞান", short: "বিজ্ঞান", marks: 15 },
  { id: "ict", name: "কম্পিউটার ও তথ্য প্রযুক্তি", short: "ICT", marks: 15 },
  { id: "math", name: "গাণিতিক যুক্তি", short: "গণিত", marks: 20 },
  { id: "mental", name: "মানসিক দক্ষতা", short: "মানসিক", marks: 15 },
  { id: "ethics", name: "নৈতিকতা, মূল্যবোধ ও সুশাসন", short: "নৈতিকতা", marks: 15 },
];

export const subjectInfo = (id) => BLUEPRINT.find((s) => s.id === id) || null;
