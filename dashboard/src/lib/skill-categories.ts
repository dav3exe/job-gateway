/**
 * The categories owners open to find a skill (Tolu, 27 Dec 2026). They live in the code because each has its own
 * moving drawing (components/skill-art.tsx): a new one needs its line here and its drawing there. An id is stored with
 * each skill, so it never changes.
 */
export const SKILL_CATEGORIES = [
  { id: 'writing', name: 'Writing', line: 'Emails, posts and anything else you put into words.' },
  { id: 'applications', name: 'Applications', line: 'Letters and forms for a job you want.' },
  { id: 'cvs', name: 'CVs', line: 'A CV that suits the job you are applying for.' },
  { id: 'interviews', name: 'Interviews', line: 'Practice, likely questions and better answers.' },
  { id: 'finding-jobs', name: 'Finding jobs', line: 'Better ways to find work that suits you.' },
  { id: 'companies', name: 'Company research', line: 'What a company does and what it is like.' },
  { id: 'following-up', name: 'Following up', line: 'What to send when a company goes quiet.' },
  { id: 'pay', name: 'Pay and offers', line: 'Salary questions, offers and asking for more.' },
  { id: 'profiles', name: 'Online profiles', line: 'LinkedIn and other pages employers look at.' },
  { id: 'reaching-out', name: 'Reaching out', line: 'First messages to people who are hiring.' },
  { id: 'portfolio', name: 'Portfolio', line: 'Showing the work you have done.' },
  { id: 'learning', name: 'Learning', line: 'Picking up what a job asks for.' },
  { id: 'organised', name: 'Staying organised', line: 'Deadlines, interviews and what to do next.' },
  { id: 'coding', name: 'Coding', line: 'Coding tests and technical work.' },
  { id: 'safety', name: 'Staying safe', line: 'Spotting fake jobs and protecting your details.' },
  { id: 'freelance', name: 'Freelance work', line: 'Quotes, clients and getting paid.' },
] as const;

export type SkillCategory = (typeof SKILL_CATEGORIES)[number]['id'];

export const CATEGORY_IDS = SKILL_CATEGORIES.map((category) => category.id);

/** The category a stored or typed id names, if there is one. */
export const categoryOf = (id: string | null | undefined) => SKILL_CATEGORIES.find((category) => category.id === id);
