package ai

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"termgod/internal/types"
)

func TestQueryAuthExtractionAndOllamaMode(t *testing.T) {
	var seenAuth string
	var seenReq chatCompletionReq

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenAuth = r.Header.Get("Authorization")
		if r.URL.Path != "/v1/chat/completions" {
			http.Error(w, "wrong path", http.StatusNotFound)
			return
		}
		if err := json.NewDecoder(r.Body).Decode(&seenReq); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"model": "deepseek-chat",
			"choices": []map[string]any{
				{
					"message": map[string]string{
						"role":    "assistant",
						"content": "检查 8080 端口占用情况：\n```bash\nss -tulpn | grep :8080\n```\n可查看对应进程 PID。",
					},
				},
			},
		})
	}))
	defer srv.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// 1. Missing API key rejected for non-Ollama providers
	if _, err := Query(ctx, types.AIConfig{
		Provider: "deepseek",
		BaseURL:  srv.URL + "/v1",
	}, types.AIRequest{Prompt: "hello"}); err == nil {
		t.Fatal("expected error when API key is missing for deepseek")
	}

	// 2. Successful generate query with Bearer token and command extraction
	resp, err := Query(ctx, types.AIConfig{
		Provider: "deepseek",
		BaseURL:  srv.URL + "/v1",
		APIKey:   "sk-test-123",
		Model:    "deepseek-chat",
	}, types.AIRequest{
		Mode:   "generate",
		Prompt: "查看 8080 端口占用",
	})
	if err != nil {
		t.Fatalf("Query failed: %v", err)
	}
	if seenAuth != "Bearer sk-test-123" {
		t.Fatalf("expected Bearer auth header, got %q", seenAuth)
	}
	if resp.SuggestedCommand != "ss -tulpn | grep :8080" {
		t.Fatalf("unexpected SuggestedCommand: %q", resp.SuggestedCommand)
	}
	if resp.Model != "deepseek-chat" || !strings.Contains(resp.Explanation, "检查 8080 端口占用") {
		t.Fatalf("unexpected response fields: %+v", resp)
	}

	// 3. Diagnose mode passes terminal context and Ollama mode works without API key
	seenAuth = "sentinel"
	resp2, err := Query(ctx, types.AIConfig{
		Provider: "ollama",
		BaseURL:  srv.URL + "/v1",
		Model:    "qwen2.5-coder",
	}, types.AIRequest{
		Mode:            "diagnose",
		TerminalContext: "Error: listen tcp :8080: bind: address already in use",
		History: []types.AIMessage{
			{Role: "user", Content: "启动服务"},
			{Role: "assistant", Content: "请运行服务命令"},
		},
	})
	if err != nil {
		t.Fatalf("Ollama Query failed: %v", err)
	}
	if seenAuth != "" {
		t.Fatalf("expected no Authorization header for empty key in Ollama mode, got %q", seenAuth)
	}
	if len(seenReq.Messages) != 4 {
		t.Fatalf("expected 4 messages (system + 2 history + user), got %d", len(seenReq.Messages))
	}
	if !strings.Contains(seenReq.Messages[3].Content, "address already in use") {
		t.Fatalf("expected terminal context in user message, got %q", seenReq.Messages[3].Content)
	}
	if resp2.SuggestedCommand != "ss -tulpn | grep :8080" {
		t.Fatalf("unexpected diagnose SuggestedCommand: %q", resp2.SuggestedCommand)
	}
}

func TestQueryAPIErrorHandling(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"error":{"message":"invalid api key"}}`))
	}))
	defer srv.Close()

	_, err := Query(context.Background(), types.AIConfig{
		Provider: "openai",
		BaseURL:  srv.URL + "/v1",
		APIKey:   "bad",
	}, types.AIRequest{Prompt: "test"})
	if err == nil || !strings.Contains(err.Error(), "401") || !strings.Contains(err.Error(), "invalid api key") {
		t.Fatalf("expected formatted 401 error, got: %v", err)
	}
}
