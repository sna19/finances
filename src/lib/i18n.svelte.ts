/**
 * Two languages, Russian and Hebrew (the owner's request): the interface's own words are here, what the family
 * types stays as typed. Hebrew turns the page right-to-left. The choice is kept on the device.
 */
export type Lang = 'ru' | 'he';
const KEY = 'finances-lang';

const D = {
	'app.name': ['Финансы', 'כספים'],
	'nav.balance': ['Баланс', 'מאזן'],
	'nav.settings': ['Настройки', 'הגדרות'],
	'balance.title': ['Баланс месяца', 'מאזן חודשי'],
	'balance.remind': ['Сколько останется, когда всё спишется?', 'כמה יישאר אחרי כל החיובים?'],
	'view.all': ['Вместе', 'יחד'],
	'sec.start': ['На счетах', 'יתרה בחשבון'],
	'sec.cards': ['Кредитные карты', 'כרטיסי אשראי'],
	'sec.standing': ['Постоянные платежи', 'הוראות קבע'],
	'sec.bank': ['Банк', 'בנק'],
	'sec.other': ['Другое', 'אחרות'],
	'sec.income': ['Доходы', 'הכנסות'],
	'sum.start': ['На счетах', 'בחשבון'],
	'sum.income': ['Доходы', 'הכנסות'],
	'sum.spent': ['Расходы', 'הוצאות'],
	'sum.balance': ['Баланс', 'מאזן'],
	'sum.family': ['Семья вместе', 'המשפחה יחד'],
	'sum.inside': ['Между собой — в общий итог не входит', 'העברות בינינו — לא נכללות בסך הכול'],
	'line.label': ['Что', 'מה'],
	'line.amount': ['Сумма', 'סכום'],
	'line.add': ['Строка', 'שורה'],
	'line.from': ['от', 'מאת'],
	'line.to': ['→', '←'],
	'line.more': ['Ещё о строке', 'עוד על השורה'],
	'line.transfer': ['Передать', 'להעביר אל'],
	'line.transfer.hint': ['Деньги уходят из этого баланса и приходят в другой; в семейный итог не входят.', 'הכסף יוצא מהמאזן הזה ונכנס לשני; לא נכלל בסך המשפחתי.'],
	'line.transfer.none': ['никому — обычный расход', 'לאף אחד — הוצאה רגילה'],
	'line.carry': ['В следующий месяц', 'לחודש הבא'],
	'carry.amount': ['с суммой', 'עם הסכום'],
	'carry.label': ['пустой строкой', 'שורה ריקה'],
	'carry.none': ['не переносить', 'לא להעביר'],
	'line.note': ['Заметка', 'הערה'],
	'line.delete': ['Удалить строку', 'למחוק שורה'],
	'line.breakdown': ['Слагаемые', 'פירוט'],
	'month.empty': ['Месяц ещё не начат', 'החודש עוד לא נפתח'],
	'month.start': ['Начать месяц', 'לפתוח חודש'],
	'month.from': ['Строки возьму из', 'אקח את השורות מ־'],
	'month.fromAccounts': ['Строки появятся по вашим картам и счетам.', 'השורות ייווצרו לפי הכרטיסים והחשבונות.'],
	'month.prev': ['Предыдущий месяц', 'החודש הקודם'],
	'month.next': ['Следующий месяц', 'החודש הבא'],
	'month.today': ['Этот месяц', 'החודש הנוכחי'],
	'done': ['Готово', 'סיום'],
	'save': ['Сохранить', 'לשמור'],
	'cancel': ['Отмена', 'ביטול'],
	'error.net': ['Нет связи с сервером', 'אין חיבור לשרת'],
	'setup.title': ['Кто ведёт бюджет', 'מי מנהל את התקציב'],
	'setup.lead': ['Два человека — у каждого свой баланс, и общий баланс семьи. Впишите имена, карты и счета — по одному в строке. Всё можно поменять позже в настройках.', 'שני אנשים — לכל אחד מאזן משלו, ומאזן משפחתי משותף. כתבו שמות, כרטיסים וחשבונות — אחד בכל שורה. אפשר לשנות אחר כך בהגדרות.'],
	'setup.name': ['Имя', 'שם'],
	'setup.cards': ['Кредитные карты', 'כרטיסי אשראי'],
	'setup.banks': ['Счета в банке', 'חשבונות בנק'],
	'setup.perLine': ['по одной в строке', 'אחד בכל שורה'],
	'setup.go': ['Начать', 'להתחיל'],
	'settings.title': ['Настройки', 'הגדרות'],
	'settings.people': ['Люди', 'אנשים'],
	'settings.accounts': ['Карты и счета', 'כרטיסים וחשבונות'],
	'settings.accounts.hint': ['У каждой карты и счёта — хозяин: в чьём балансе стоит её счёт. «Общая» — ею пользуются оба. Новая карта появится в месяце после «Начать месяц» или сразу в следующем.', 'לכל כרטיס וחשבון יש בעלים: במאזן של מי החיוב מופיע. «משותף» — שניכם משתמשים. כרטיס חדש יופיע בחודש אחרי «לפתוח חודש» או בחודש הבא.'],
	'settings.add': ['Добавить', 'להוסיף'],
	'settings.lang': ['Язык', 'שפה'],
	'kind.card': ['Карта', 'כרטיס'],
	'kind.bank': ['Счёт', 'חשבון'],
	'kind.cash': ['Наличные', 'מזומן'],
	'acc.joint': ['общая', 'משותף'],
	'acc.archive': ['В архив', 'לארכיון'],
	'acc.restore': ['Вернуть', 'להחזיר'],
	'acc.archived': ['В архиве', 'בארכיון'],
	'acc.name': ['Название', 'שם'],
	'back': ['Назад', 'חזרה']
} as const;
export type Key = keyof typeof D;

class I18n {
	lang = $state<Lang>('ru');
	constructor() {
		try {
			const v = localStorage.getItem(KEY);
			if (v === 'he' || v === 'ru') this.lang = v;
		} catch {
			/* a private window: Russian */
		}
		this.apply();
	}
	set(l: Lang) {
		this.lang = l;
		try {
			localStorage.setItem(KEY, l);
		} catch {
			/* ignore */
		}
		this.apply();
	}
	private apply() {
		if (typeof document === 'undefined') return;
		document.documentElement.lang = this.lang;
		document.documentElement.dir = this.lang === 'he' ? 'rtl' : 'ltr';
		document.title = D['app.name'][this.lang === 'he' ? 1 : 0];
	}
	get locale() {
		return this.lang === 'he' ? 'he-IL' : 'ru-RU';
	}
}
export const i18n = new I18n();
export const t = (k: Key): string => D[k][i18n.lang === 'he' ? 1 : 0];
/** every key, for the test that both languages are filled */
export const DICT: Record<string, readonly [string, string]> = D;

/** «октябрь 2026» / «אוקטובר 2026» */
export function monthName(m: string): string {
	const [y, mo] = m.split('-').map(Number);
	const s = new Intl.DateTimeFormat(i18n.locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, mo - 1, 1)));
	return s.replace(/\s*г\.$/, '').replace(/^./, (c) => c.toUpperCase());
}
