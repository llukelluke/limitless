package com.example.limitless.repository;

import com.example.limitless.entity.JournalEntry;
import java.time.LocalDate;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

public interface JournalEntryRepository extends JpaRepository<JournalEntry, Integer>,
        JpaSpecificationExecutor<JournalEntry> {
    long countByStatus(JournalEntry.JournalStatus status);

    long countByStatusAndEntryType(JournalEntry.JournalStatus status, JournalEntry.JournalEntryType type);

    boolean existsByEntryTypeAndStatus(JournalEntry.JournalEntryType type, JournalEntry.JournalStatus status);

    boolean existsByStatusAndEntryDateLessThanEqual(JournalEntry.JournalStatus status, LocalDate date);

    Optional<JournalEntry> findFirstByEntryTypeAndStatusOrderByEntryDateDesc(JournalEntry.JournalEntryType type,
                                                                            JournalEntry.JournalStatus status);
}
