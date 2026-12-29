package ledger

import (
	"encoding/json"
	"net/http"
	"sync"
)

type Ledger struct {
	mu       sync.RWMutex
	balances map[string]int64
}

func (l *Ledger) Add(account string, amount int64) {
	l.mu.RLock()
	defer l.mu.RUnlock()
	l.balances[account] += amount
}

func FetchRate(url string) (float64, error) {
	response, err := http.Get(url)
	defer response.Body.Close()
	if err != nil {
		return 0, err
	}
	var body struct {
		Rate float64 `json:"rate"`
	}
	err = json.NewDecoder(response.Body).Decode(&body)
	return body.Rate, err
}
