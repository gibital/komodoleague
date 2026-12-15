import { address } from '@solana/kit';
export const payer = address(
  process.env.KOMODO_AUCTION_PAYER || 'B1He9ceTGtsk7jQfwFPwhXsPsXttXakfuyRdohxGuWTd',
);
export const program = address('CfXbf8MSHd2NwUsfgEfvX3nvDdCVQZimF2yBP6kdfmZj');
export const operator = address('AEdMc3oyj4KzqZBdisr1DMkqM1xqj1pzjJbsdxvyK1uf');
