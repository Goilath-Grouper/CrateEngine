package main

import (
	"errors"
	"net"
	"net/url"
	"regexp"
	"strings"
)

// Offer is a model Crate Engine can download through LM Studio.
type Offer struct {
	ID    string  `json:"id"` // what LM Studio calls it, or its Hugging Face page
	Name  string  `json:"name"`
	About string  `json:"about"`
	Sizes []Quant `json:"sizes"`
	match string  // part of the name LM Studio lists it under
	rank  int     // better at building games
	Need  float64 `json:"need"` // GB of graphics memory to run it well, with room for a long request
}
type Quant struct {
	Q    string  `json:"q"` // empty: LM Studio picks
	Name string  `json:"name"`
	GB   float64 `json:"gb"`
}

var offers = []Offer{
	{ID: "qwen/qwen3.8-27b", Name: "Qwen 3.8 27B", About: "The strongest here for big scenes, scripts and long requests. For graphics cards with 24 GB.", Sizes: []Quant{{"", "", 16.1}}, match: "qwen3.8-27b", rank: 8, Need: 20},
	{ID: "qwen/qwen3-coder-30b", Name: "Qwen3 Coder 30B", About: "Made for writing code, so it's good at scripts. Quick for its size, even when part of it sits in main memory.", Sizes: []Quant{{"", "", 18.6}}, match: "qwen3-coder-30b", rank: 7, Need: 21},
	{ID: "openai/gpt-oss-20b", Name: "gpt-oss 20B", About: "Fast, and careful with rules and scripts. For graphics cards with 16 GB.", Sizes: []Quant{{"", "", 12.1}}, match: "gpt-oss-20b", rank: 6, Need: 14.5},
	{ID: "google/gemma-4-12b", Name: "Gemma 4 12B", About: "A good all-rounder that writes nice stories and dialogue. For graphics cards with 12 GB.", Sizes: []Quant{{"", "", 7.4}}, match: "gemma-4-12b", rank: 5, Need: 10.5},
	{ID: "qwen/qwen3-14b", Name: "Qwen3 14B", About: "Older than the others, but steady at following instructions. For graphics cards with 12 GB.", Sizes: []Quant{{"", "", 9}}, match: "qwen3-14b", rank: 4, Need: 11.5},
	{ID: "https://huggingface.co/bartowski/huihui-ai_Qwen3-14B-abliterated-GGUF", Name: "Qwen3 14B abliterated", About: "Qwen3 14B, changed by other people so it rarely refuses. Handy for crime stories and rough dialogue. It can also say things you wouldn't want in a game, so read what it writes.", Sizes: []Quant{{"Q4_K_M", "Smallest", 9}, {"Q5_K_M", "Better", 10.5}, {"Q6_K", "Even better", 12.1}, {"Q8_0", "Best", 15.7}}, match: "qwen3-14b-abliterated", rank: 3, Need: 11.5},
	{ID: "qwen/qwen3.5-9b", Name: "Qwen 3.5 9B", About: "The best pick for graphics cards with 8 GB.", Sizes: []Quant{{"", "", 7}}, match: "qwen3.5-9b", rank: 2, Need: 8},
	{ID: "qwen/qwen3.5-4b", Name: "Qwen 3.5 4B", About: "Small enough for laptops and PCs without a graphics card. Best for short, simple requests.", Sizes: []Quant{{"", "", 3.75}}, match: "qwen3.5-4b", rank: 1, Need: 5},
}

func (o Offer) is(key string) bool { // whether a model in LM Studio is this one
	k := strings.ToLower(key)
	if !strings.Contains(k, o.match) || strings.Contains(k, "distill") || strings.Contains(k, "embed") {
		return false
	}
	return strings.Contains(o.match, "abliterated") || !strings.Contains(k, "abliterated")
}

// fits says how a download would run here: good, slow (shared with main memory), no, or nothing when that can't be told.
func fits(need, gpu, ram float64) string {
	switch {
	case ram <= 0 && gpu <= 0:
		return ""
	case gpu >= need:
		return "good"
	case gpu*.9+ram*.6 >= need:
		return "slow"
	}
	return "no"
}

// bestOffer is the strongest model that runs well here.
func bestOffer(gpu, ram float64) Offer {
	b := offers[len(offers)-1]
	if gpu <= 0 && ram <= 0 {
		b = offers[len(offers)-2]
	}
	for _, o := range offers {
		if o.rank > b.rank && !strings.Contains(o.match, "abliterated") && fits(o.Need, gpu, ram) == "good" {
			b = o
		}
	}
	return b
}

type OfferNow struct { // an offer as it stands on this PC
	Offer
	Have string   `json:"have"` // its name in LM Studio, when it's there
	Use  bool     `json:"use"`  // it answers the requests now
	Best bool     `json:"best"`
	Fit  []string `json:"fit"` // one for each size
}
type Picks struct {
	GPU  float64    `json:"gpu"` // GB, 0 when unknown
	RAM  float64    `json:"ram"`
	List []OfferNow `json:"list"`
}

func picks(st LMStatus, gpu, ram float64) Picks {
	p, b := Picks{GPU: gpu, RAM: ram}, bestOffer(gpu, ram)
	for _, o := range offers {
		n := OfferNow{Offer: o, Best: o.ID == b.ID && gpu+ram > 0}
		for _, s := range o.Sizes {
			n.Fit = append(n.Fit, fits(o.Need+s.GB-o.Sizes[0].GB, gpu, ram))
		}
		for _, m := range st.Models {
			if o.is(m.Key) && (n.Have == "" || m.Key == st.Use) {
				n.Have, n.Use = m.Key, m.Key == st.Use
			}
		}
		p.List = append(p.List, n)
	}
	return p
}

// mine is whether the address is this very PC.
func (l LM) mine() bool {
	u, err := url.Parse(l.S.LMURL)
	if err != nil {
		return false
	}
	h := u.Hostname()
	ip := net.ParseIP(h)
	if strings.EqualFold(h, "localhost") || ip != nil && ip.IsLoopback() {
		return true
	}
	all, _ := net.InterfaceAddrs()
	for _, a := range all {
		if n, ok := a.(*net.IPNet); ok && ip != nil && n.IP.Equal(ip) {
			return true
		}
	}
	return false
}

// here reports this PC's memory, unless LM Studio runs on another one.
func (l LM) here() (gpu, ram float64) {
	if !l.mine() {
		return 0, 0
	}
	return memoryGB()
}

var reHub = regexp.MustCompile(`^[A-Za-z0-9][\w.-]*/[A-Za-z0-9][\w.-]*$`)
var reQuant = regexp.MustCompile(`^[A-Za-z0-9_]{0,16}$`)

// wanted turns what was picked or typed into something LM Studio can download.
func wanted(id, quant string) (Offer, string, error) {
	id = strings.TrimSpace(id)
	if !reQuant.MatchString(quant) {
		return Offer{}, "", errors.New("that isn't a size LM Studio knows, such as Q4_K_M")
	}
	if id == "" {
		gpu, ram := (LM{settings()}).here()
		return bestOffer(gpu, ram), "", nil
	}
	for _, o := range offers {
		if o.ID == id {
			for _, s := range o.Sizes {
				if s.Q == quant {
					return o, quant, nil
				}
			}
			return o, o.Sizes[0].Q, nil
		}
	}
	p, hub := strings.CutPrefix(strings.TrimRight(strings.SplitN(id, "?", 2)[0], "/"), "https://huggingface.co/")
	if s := strings.SplitN(p, "/", 4); hub && len(s) > 2 { // a link to one file or a tab of the page
		p = s[0] + "/" + s[1]
	}
	if !reHub.MatchString(p) {
		return Offer{}, "", errors.New("paste a model's name like qwen/qwen3.5-9b, or its page on huggingface.co")
	}
	n := p[strings.Index(p, "/")+1:]
	m := strings.ToLower(n)
	if strings.HasSuffix(m, "-gguf") {
		m, n = m[:len(m)-5], n[:len(n)-5]
	}
	if hub {
		p = "https://huggingface.co/" + p
	} else {
		quant = ""
	}
	if hub && quant == "" {
		quant = "Q4_K_M"
	}
	return Offer{ID: p, Name: n, match: m}, quant, nil
}
