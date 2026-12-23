package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"termgod/internal/types"
)

const (
	defaultHTTPTimeout    = 60 * time.Second
	maxTerminalContextLen = 8192
)

var (
	fencedBlockRe = regexp.MustCompile("(?s)```([a-zA-Z0-9_+-]*)[ \t]*\r?\n(.*?)```")
	shellLangs    = map[string]bool{
		"":           true,
		"sh":         true,
		"bash":       true,
		"zsh":        true,
		"shell":      true,
		"console":    true,
		"powershell": true,
		"ps1":        true,
		"pwsh":       true,
		"cmd":        true,
		"bat":        true,
	}
)

type chatCompletionReq struct {
	Model       string            `json:"model"`
	Messages    []types.AIMessage `json:"messages"`
	Temperature float64           `json:"temperature,omitempty"`
}

type chatCompletionResp struct {
	Model   string `json:"model"`
	Choices []struct {
		Message types.AIMessage `json:"message"`
	} `json:"choices"`
	Error *struct {
		Message string `json:"message"`
		Type    string `json:"type"`
	} `json:"error,omitempty"`
}

// Query calls an OpenAI-compatible /chat/completions endpoint and extracts any
// suggested shell command from fenced Markdown code blocks.
func Query(ctx context.Context, cfg types.AIConfig, req types.AIRequest) (types.AIResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	endpoint, model, err := resolveConfig(cfg)
	if err != nil {
		return types.AIResponse{}, err
	}

	messages := buildMessages(cfg, req)
	if len(messages) < 2 {
		return types.AIResponse{}, errors.New("ai: prompt or terminal context is required")
	}

	bodyBytes, err := json.Marshal(chatCompletionReq{
		Model:       model,
		Messages:    messages,
		Temperature: 0.2,
	})
	if err != nil {
		return types.AIResponse{}, fmt.Errorf("ai: marshal request: %w", err)
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(bodyBytes))
	if err != nil {
		return types.AIResponse{}, fmt.Errorf("ai: build http request: %w", err)
	}
	httpReq.Header.Set("Content-Type", "application/json")
	if key := strings.TrimSpace(cfg.APIKey); key != "" {
		httpReq.Header.Set("Authorization", "Bearer "+key)
	}

	client := &http.Client{Timeout: defaultHTTPTimeout}
	resp, err := client.Do(httpReq)
	if err != nil {
		return types.AIResponse{}, fmt.Errorf("ai: request failed: %w", err)
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if err != nil {
		return types.AIResponse{}, fmt.Errorf("ai: read response: %w", err)
	}

	var parsed chatCompletionResp
	_ = json.Unmarshal(respBody, &parsed)

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		if parsed.Error != nil && parsed.Error.Message != "" {
			return types.AIResponse{}, fmt.Errorf("ai: API error (%d): %s", resp.StatusCode, parsed.Error.Message)
		}
		snippet := strings.TrimSpace(string(respBody))
		if len(snippet) > 240 {
			snippet = snippet[:240] + "..."
		}
		return types.AIResponse{}, fmt.Errorf("ai: API error (%d): %s", resp.StatusCode, snippet)
	}

	if len(parsed.Choices) == 0 {
		return types.AIResponse{}, errors.New("ai: empty response choices from provider")
	}

	content := strings.TrimSpace(parsed.Choices[0].Message.Content)
	respModel := parsed.Model
	if respModel == "" {
		respModel = model
	}

	suggested, explanation := extractCommandAndExplanation(content)
	return types.AIResponse{
		Content:          content,
		SuggestedCommand: suggested,
		Explanation:      explanation,
		Model:            respModel,
	}, nil
}

func resolveConfig(cfg types.AIConfig) (endpoint string, model string, err error) {
	provider := strings.ToLower(strings.TrimSpace(cfg.Provider))
	baseURL := strings.TrimSpace(cfg.BaseURL)
	if baseURL == "" {
		switch provider {
		case "openai":
			baseURL = "https://api.openai.com/v1"
		case "ollama":
			baseURL = "http://127.0.0.1:11434/v1"
		default:
			baseURL = "https://api.deepseek.com/v1"
		}
	}

	if strings.HasSuffix(strings.TrimRight(baseURL, "/"), "/chat/completions") {
		endpoint = strings.TrimRight(baseURL, "/")
	} else {
		endpoint = strings.TrimRight(baseURL, "/") + "/chat/completions"
	}

	model = strings.TrimSpace(cfg.Model)
	if model == "" {
		switch provider {
		case "openai":
			model = "gpt-4o-mini"
		case "ollama":
			model = "llama3.2"
		default:
			model = "deepseek-chat"
		}
	}

	if provider != "ollama" && !isLocalOllamaURL(baseURL) && strings.TrimSpace(cfg.APIKey) == "" {
		return "", "", errors.New("ai: API Key 未配置，请在「设置 -> AI 助手」中填写 API Key 或切换为本地 Ollama")
	}
	return endpoint, model, nil
}

func isLocalOllamaURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	host := strings.ToLower(u.Hostname())
	port := u.Port()
	return (host == "127.0.0.1" || host == "localhost") && port == "11434"
}

func buildMessages(cfg types.AIConfig, req types.AIRequest) []types.AIMessage {
	sysPrompt := buildSystemPrompt(req.Mode, cfg.SystemPrompt)
	msgs := []types.AIMessage{{Role: "system", Content: sysPrompt}}

	for _, h := range req.History {
		role := strings.ToLower(strings.TrimSpace(h.Role))
		if role != "user" && role != "assistant" {
			continue
		}
		if strings.TrimSpace(h.Content) == "" {
			continue
		}
		msgs = append(msgs, types.AIMessage{Role: role, Content: h.Content})
	}

	prompt := strings.TrimSpace(req.Prompt)
	termCtx := trimTerminalContext(req.TerminalContext)

	var userMsg string
	switch {
	case termCtx != "" && prompt != "":
		userMsg = fmt.Sprintf("当前终端输出上下文：\n```\n%s\n```\n\n问题/需求：%s", termCtx, prompt)
	case termCtx != "":
		userMsg = fmt.Sprintf("当前终端输出上下文：\n```\n%s\n```\n\n请分析上述终端输出中的报错原因并给出修复命令。", termCtx)
	case prompt != "":
		userMsg = prompt
	default:
		return msgs
	}

	msgs = append(msgs, types.AIMessage{Role: "user", Content: userMsg})
	return msgs
}

func buildSystemPrompt(mode, custom string) string {
	var base string
	switch strings.ToLower(strings.TrimSpace(mode)) {
	case "generate":
		base = "你是 TermGod 终端运维 AI 助手。请将用户的自然语言需求转换为一条安全、精准的 Shell 命令（优先使用 Markdown 代码块 ```bash ... ``` 包裹），并用简练的中文说明命令作用与注意事项。"
	case "diagnose":
		base = "你是 TermGod 终端故障诊断专家。请结合提供的终端输出上下文与用户问题，用简练中文定位根本原因，并在 Markdown 代码块（如 ```bash ... ```）中给出可直接执行的排查或修复命令。"
	default:
		base = "你是 TermGod 终端智能运维助手，精通 Linux、Windows PowerShell、Docker、Kubernetes、网络排查与系统调优。请用清晰简练的中文回答，若涉及可执行命令请放在 Markdown 代码块（如 ```bash ... ```）中。"
	}
	if extra := strings.TrimSpace(custom); extra != "" {
		return base + "\n\n额外指示：" + extra
	}
	return base
}

func trimTerminalContext(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	lines := strings.Split(strings.ReplaceAll(trimmed, "\r\n", "\n"), "\n")
	if len(lines) > 50 {
		lines = lines[len(lines)-50:]
	}
	joined := strings.Join(lines, "\n")
	if len(joined) > maxTerminalContextLen {
		joined = joined[len(joined)-maxTerminalContextLen:]
	}
	return joined
}

func extractCommandAndExplanation(content string) (suggested, explanation string) {
	matches := fencedBlockRe.FindAllStringSubmatchIndex(content, -1)
	if len(matches) == 0 {
		return "", content
	}

	chosen := matches[0]
	for _, m := range matches {
		lang := strings.ToLower(strings.TrimSpace(content[m[2]:m[3]]))
		if shellLangs[lang] {
			chosen = m
			break
		}
	}

	cmd := strings.TrimSpace(content[chosen[4]:chosen[5]])
	outside := strings.TrimSpace(content[:chosen[0]] + "\n" + content[chosen[1]:])
	if outside == "" {
		outside = content
	}
	return cmd, outside
}
