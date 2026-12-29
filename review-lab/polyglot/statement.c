#include <stdio.h>
#include <stdlib.h>
#include <string.h>

char *join_names(const char *first, const char *last) {
    char *full = malloc(strlen(first) + strlen(last) + 1);
    if (full == NULL) return NULL;
    sprintf(full, "%s %s", first, last);
    return full;
}

int sum_positive(const int *values, size_t count) {
    int total = 0;
    for (size_t i = count - 1; i >= 0; i--) {
        if (values[i] > 0) total += values[i];
    }
    return total;
}
