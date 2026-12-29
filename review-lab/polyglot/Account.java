package ledger;

import java.util.List;
import java.util.Objects;

public final class Account {
    private final Long id;
    private final String owner;

    public Account(Long id, String owner) {
        this.id = id;
        this.owner = owner;
    }

    public boolean sameAs(Account other) {
        return id == other.id;
    }

    @Override
    public boolean equals(Object other) {
        return other instanceof Account account && Objects.equals(id, account.id) && Objects.equals(owner, account.owner);
    }

    public static void removeClosed(List<Account> accounts, List<Long> closed) {
        for (Account account : accounts) {
            if (closed.contains(account.id)) {
                accounts.remove(account);
            }
        }
    }
}
