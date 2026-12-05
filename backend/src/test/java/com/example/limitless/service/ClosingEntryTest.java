package com.example.limitless.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.limitless.dto.JournalLineRequest;
import com.example.limitless.entity.Account;
import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Sprint 5: the closing entry zeroes revenue, expenses and dividends through Income Summary into Retained Earnings. */
class ClosingEntryTest {

    private static Account account(int id, String name, String category, boolean debitNormal, String balance) {
        Account a = new Account();
        a.setId(id);
        a.setName(name);
        a.setCategory(category);
        a.setSide(debitNormal ? Account.normalSide.LEFT : Account.normalSide.RIGHT);
        a.setInitialBalance(new BigDecimal(balance));
        return a;
    }

    private final Account cash = account(1, "Cash", "Asset", true, "27295.00");
    private final Account summary = account(2, "Income Summary", "Equity", false, "0.00");
    private final Account retained = account(3, "Retained Earnings", "Equity", false, "0.00");

    /** "account side amount", summed per account and side so the test does not depend on line order. */
    private static Map<String, BigDecimal> totals(List<JournalLineRequest> lines) {
        Map<String, BigDecimal> m = new HashMap<>();
        for (JournalLineRequest l : lines) m.merge(l.accountId() + " " + l.side(), l.amount(), BigDecimal::add);
        return m;
    }

    private static BigDecimal sum(List<JournalLineRequest> lines, String side) {
        return lines.stream().filter(l -> l.side().equals(side)).map(JournalLineRequest::amount)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    @Test
    void professorsProblemNetIncome() {
        Account fees = account(10, "Service Revenue", "Revenue", false, "13425.00");
        Account wages = account(20, "Salaries Expense", "Expense", true, "6000.00");
        Account rent = account(21, "Rent Expense", "Expense", true, "2900.00");

        var lines = StatementService.closingLines(List.of(cash, summary, retained, fees, wages, rent),
                Map.of(), summary, retained);
        var t = totals(lines);

        assertThat(t.get("10 DEBIT")).isEqualByComparingTo("13425");   // revenue zeroed
        assertThat(t.get("20 CREDIT")).isEqualByComparingTo("6000");    // expenses zeroed
        assertThat(t.get("21 CREDIT")).isEqualByComparingTo("2900");
        assertThat(t.get("2 CREDIT")).isEqualByComparingTo("13425");    // Income Summary: revenue in
        assertThat(t.get("2 DEBIT")).isEqualByComparingTo("13425");     // 8,900 expenses + 4,525 to RE
        assertThat(t.get("3 CREDIT")).isEqualByComparingTo("4525");     // net income to Retained Earnings
        assertThat(t).doesNotContainKey("1 DEBIT").doesNotContainKey("1 CREDIT"); // permanent accounts untouched
        assertThat(lines).filteredOn(l -> l.accountId() == 2).hasSize(2); // Income Summary once per side
        assertThat(sum(lines, "DEBIT")).isEqualByComparingTo(sum(lines, "CREDIT"));
    }

    @Test
    void netLossAndDividendsDebitRetainedEarnings() {
        Account fees = account(10, "Service Revenue", "Revenue", false, "1000.00");
        Account wages = account(20, "Salaries Expense", "Expense", true, "1500.00");
        Account dividends = account(30, "Dividends Declared", "Equity", true, "200.00");

        var lines = StatementService.closingLines(List.of(summary, retained, fees, wages, dividends),
                Map.of(), summary, retained);
        var t = totals(lines);

        assertThat(t.get("30 CREDIT")).isEqualByComparingTo("200");
        assertThat(t.get("3 DEBIT")).isEqualByComparingTo("700");       // 500 loss + 200 dividends
        assertThat(lines).filteredOn(l -> l.accountId() == 3).hasSize(1); // one Retained Earnings line
        assertThat(t.get("2 CREDIT")).isEqualByComparingTo("1500");     // 1,000 revenue + 500 loss closed out
        assertThat(t.get("2 DEBIT")).isEqualByComparingTo("1500");
        assertThat(sum(lines, "DEBIT")).isEqualByComparingTo(sum(lines, "CREDIT"));
    }

    @Test
    void nothingToCloseWhenTemporaryAccountsAreZero() {
        Account fees = account(10, "Service Revenue", "Revenue", false, "0.00");
        assertThat(StatementService.closingLines(List.of(cash, summary, retained, fees), Map.of(), summary, retained))
                .isEmpty();
    }
}
