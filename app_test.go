package main

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

var docx = []byte("PK\x03\x04 the rest of a zip archive")

// testApp is an App whose save dialog answers with path and records what
// it was asked, and whose message boxes are recorded instead of shown.
func testApp(t *testing.T, path string) (*App, *runtime.SaveDialogOptions, *[]string) {
	t.Helper()
	asked := &runtime.SaveDialogOptions{}
	var boxes []string
	a := &App{
		saveDialog: func(_ context.Context, o runtime.SaveDialogOptions) (string, error) {
			*asked = o
			return path, nil
		},
		errorBox: func(_ context.Context, _, message string) { boxes = append(boxes, message) },
	}
	a.startup(context.Background())
	return a, asked, &boxes
}

func TestSaveDocxWritesWhereTheDialogSays(t *testing.T) {
	path := filepath.Join(t.TempDir(), "report_revised.docx")
	a, asked, boxes := testApp(t, path)
	got, err := a.SaveDocx("report_revised.docx", docx)
	if err != nil || got != path {
		t.Fatalf("SaveDocx = %q, %v; want %q", got, err, path)
	}
	if b, _ := os.ReadFile(path); !bytes.Equal(b, docx) {
		t.Fatalf("file holds %q", b)
	}
	if asked.DefaultFilename != "report_revised.docx" {
		t.Errorf("dialog offered %q", asked.DefaultFilename)
	}
	if len(asked.Filters) != 1 || asked.Filters[0].Pattern != "*.docx" {
		t.Errorf("dialog filters %+v", asked.Filters)
	}
	if len(*boxes) != 0 {
		t.Errorf("message boxes: %q", *boxes)
	}
}

func TestSaveDocxCancelledWritesNothing(t *testing.T) {
	a, _, _ := testApp(t, "")
	got, err := a.SaveDocx("report_revised.docx", docx)
	if got != "" || err != nil {
		t.Fatalf("SaveDocx = %q, %v; want \"\", nil", got, err)
	}
}

func TestSaveDocxReportsADialogError(t *testing.T) {
	a, _, _ := testApp(t, "")
	a.saveDialog = func(context.Context, runtime.SaveDialogOptions) (string, error) {
		return "", errors.New("no window")
	}
	if got, err := a.SaveDocx("a.docx", docx); got != "" || err == nil {
		t.Fatalf("SaveDocx = %q, %v; want an error", got, err)
	}
}

func TestSaveDocxAddsTheExtensionWhenTypedWithout(t *testing.T) {
	dir := t.TempDir()
	a, _, _ := testApp(t, filepath.Join(dir, "final"))
	got, err := a.SaveDocx("report_revised.docx", docx)
	want := filepath.Join(dir, "final.docx")
	if err != nil || got != want {
		t.Fatalf("SaveDocx = %q, %v; want %q", got, err, want)
	}
	if _, err := os.Stat(want); err != nil {
		t.Fatal(err)
	}
}

func TestSaveDocxReplacesAnExistingFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "out.docx")
	if err := os.WriteFile(path, []byte("PK\x03\x04 older and much longer contents"), 0o644); err != nil {
		t.Fatal(err)
	}
	a, _, _ := testApp(t, path)
	if _, err := a.SaveDocx("out.docx", docx); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(path); !bytes.Equal(b, docx) {
		t.Fatalf("file holds %q", b)
	}
	entries, _ := os.ReadDir(filepath.Dir(path))
	if len(entries) != 1 {
		t.Errorf("left behind: %v", entries)
	}
}

func TestSaveDocxRefusesWhatIsNotADocx(t *testing.T) {
	a, _, _ := testApp(t, filepath.Join(t.TempDir(), "x.docx"))
	a.saveDialog = func(context.Context, runtime.SaveDialogOptions) (string, error) {
		t.Fatal("the dialog opened for data that is not a .docx")
		return "", nil
	}
	if _, err := a.SaveDocx("x.docx", []byte("<html>")); err == nil {
		t.Fatal("no error")
	}
}

func TestSaveDocxFailureIsShownAndKeepsTheOldFile(t *testing.T) {
	dir := t.TempDir()
	// A folder where the file should go: the rename into place fails.
	path := filepath.Join(dir, "taken.docx")
	if err := os.Mkdir(path, 0o755); err != nil {
		t.Fatal(err)
	}
	a, _, boxes := testApp(t, path)
	if got, err := a.SaveDocx("taken.docx", docx); got != "" || err == nil {
		t.Fatalf("SaveDocx = %q, %v; want an error", got, err)
	}
	if len(*boxes) != 1 {
		t.Fatalf("message boxes: %q", *boxes)
	}
	if info, err := os.Stat(path); err != nil || !info.IsDir() {
		t.Error("what was at the path was changed")
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 1 {
		t.Errorf("left behind: %v", entries)
	}
}

func TestSaveDocxIntoAMissingFolderFails(t *testing.T) {
	a, _, boxes := testApp(t, filepath.Join(t.TempDir(), "gone", "out.docx"))
	if _, err := a.SaveDocx("out.docx", docx); err == nil {
		t.Fatal("no error")
	}
	if len(*boxes) != 1 {
		t.Errorf("message boxes: %q", *boxes)
	}
}

func TestDocxName(t *testing.T) {
	for in, want := range map[string]string{
		"report_revised.docx":    "report_revised.docx",
		"Report_revised.DOCX":    "Report_revised.DOCX",
		"notes_revised":          "notes_revised.docx",
		`a:b*c?"d"<e>|f.docx`:    "a_b_c__d__e__f.docx",
		`..\..\escape.docx`:      "escape.docx",
		"../../escape.docx":      "escape.docx",
		"  spaced.docx  ":        "spaced.docx",
		"trailing dot.":          "trailing dot.docx",
		"":                       "revised.docx",
		"tab\there_revised.docx": "tab_here_revised.docx",
	} {
		if got := docxName(in); got != want {
			t.Errorf("docxName(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestWithDocxExtension(t *testing.T) {
	for in, want := range map[string]string{
		`C:\x\a.docx`:  `C:\x\a.docx`,
		`C:\x\a.DocX`:  `C:\x\a.DocX`,
		`C:\x\a`:       `C:\x\a.docx`,
		`C:\x\a.doc`:   `C:\x\a.doc.docx`,
		`C:\x\a.docx.`: `C:\x\a.docx..docx`,
	} {
		if got := withDocxExtension(in); got != want {
			t.Errorf("withDocxExtension(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestIsZip(t *testing.T) {
	for in, want := range map[string]bool{
		"PK\x03\x04rest": true,
		"PK\x03\x04":     true,
		"PK\x05\x06":     false,
		"PK":             false,
		"":               false,
		"<html>":         false,
	} {
		if got := isZip([]byte(in)); got != want {
			t.Errorf("isZip(%q) = %v", in, got)
		}
	}
}
