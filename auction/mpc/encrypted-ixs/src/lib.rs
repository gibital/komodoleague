use arcis::*;

#[encrypted]
mod circuits {
    use arcis::*;

    // Scan a frozen book in (egg, priority) order, one latest maximum per wallet
    // and egg. A closed egg contributes to the encrypted running total only.
    pub struct Book {
        pub first: u64,
        pub second: u64,
        pub leader_credits: u64,
        pub halves: u64,
    }

    pub fn add_bid(mut book: Book, ticks: u32, credits: u32, last: bool) -> Book {
        let boost = credits as u64;
        let score = ticks as u64 * 4 + boost;
        // Arcis evaluates both paths even for an unselected branch. Match its
        // modular semantics on arbitrary test states. With zero initialization,
        // one pass and the u32 season funding cap, valid totals fit in 36 bits.
        book.halves = book.halves.wrapping_add(2 * boost);
        if score > book.first {
            book.second = book.first;
            book.first = score;
            book.leader_credits = boost;
        } else {
            book.second = book.second.max(score);
        }
        if last {
            let cap = book.first.max(40) - 40;
            book.halves = book
                .halves
                .wrapping_add(book.second.wrapping_add(4).min(cap));
            book.halves = book
                .halves
                .wrapping_sub(book.leader_credits.wrapping_mul(2));
            book.first = 0;
            book.second = 0;
            book.leader_credits = 0;
        }
        book
    }

    #[instruction]
    pub fn start_prize() -> Enc<Mxe, Book> {
        Mxe::get().from_arcis(Book {
            first: 0,
            second: 0,
            leader_credits: 0,
            halves: 0,
        })
    }

    #[instruction]
    pub fn fold_bid(
        state: Enc<Mxe, Book>,
        maximum: Enc<Shared, u32>,
        credits: u32,
        last: bool,
    ) -> Enc<Mxe, Book> {
        let book = add_bid(state.to_arcis(), maximum.to_arcis(), credits, last);
        state.owner.from_arcis(book)
    }

    #[instruction]
    pub fn publish_prize(state: Enc<Mxe, Book>, submissions: u32) -> u64 {
        let book = state.to_arcis();
        book.halves.wrapping_add(4 * submissions as u64).reveal()
    }
}

#[cfg(test)]
mod tests {
    use super::circuits::{add_bid, Book};

    fn empty() -> Book {
        Book {
            first: 0,
            second: 0,
            leader_credits: 0,
            halves: 0,
        }
    }

    #[test]
    fn cap_and_reset_across_eggs() {
        let mut b = empty();
        for (winner, second, fee) in [(100, 60, 244), (35, 34, 100), (11, 10, 4), (9, 8, 0)] {
            let before = b.halves;
            b = add_bid(b, second, 0, false);
            b = add_bid(b, winner, 0, true);
            assert_eq!(b.halves - before, fee);
        }
        let before = b.halves;
        b = add_bid(b, 50, 0, true);
        assert_eq!(b.halves - before, 4);
    }

    #[test]
    fn losing_credits_and_priority() {
        // 1.025 runner-up, 1.125 seat price, one losing boost.
        let b = add_bid(add_bid(empty(), 10, 1, false), 32, 0, true);
        assert_eq!(b.halves, 45 + 2);
        // At equal effective maxima only the later bidder's credits are forfeited.
        let a = add_bid(add_bid(empty(), 20, 0, false), 19, 4, true);
        let b = add_bid(add_bid(empty(), 19, 4, false), 20, 0, true);
        assert_eq!((a.halves, b.halves), (48, 40));
    }
}
