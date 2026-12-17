export type Item = { id: string; name: string; desc: string; price: number; price2?: number; code?: string; code2?: string; prepTime?: number };
export type Category = {
  id: string; name: string; img?: string;
  labels?: [string, string]; // nomes das 2 colunas de preço (ex.: "2 pessoas, 400g")
  note?: string; items: Item[];
};
export type Theme = { bg: string; card: string; accent: string; text: string };
export type Menu = { name: string; tagline: string; theme: Theme; notes: string[]; categories: Category[]; adminPassHash?: string; adminSalt?: string };
