package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// App is the part of the program the page calls into. It holds only what
// the page cannot do for itself: asking where to save the revised document,
// and writing it there.
type App struct {
	ctx context.Context

	// The native dialogs, replaced in the tests.
	saveDialog func(context.Context, runtime.SaveDialogOptions) (string, error)
	errorBox   func(context.Context, string, string)
}

func NewApp() *App {
	return &App{
		saveDialog: runtime.SaveFileDialog,
		errorBox: func(ctx context.Context, title, message string) {
			_, _ = runtime.MessageDialog(ctx, runtime.MessageDialogOptions{
				Type:    runtime.ErrorDialog,
				Title:   title,
				Message: message,
			})
		},
	}
}

func (a *App) startup(ctx context.Context) { a.ctx = ctx }

// SaveDocx asks where to save the revised document, offering name, and
// writes data there. It returns the path written, or "" if the dialog was
// cancelled. A write that fails is reported in a message box as well as to
// the page, since the page has nowhere to show it.
func (a *App) SaveDocx(name string, data []byte) (string, error) {
	if !isZip(data) {
		return "", errors.New("the revised document is not a .docx file")
	}
	path, err := a.saveDialog(a.ctx, runtime.SaveDialogOptions{
		Title:           "Save the revised document",
		DefaultFilename: docxName(name),
		Filters: []runtime.FileFilter{
			{DisplayName: "Word Document (*.docx)", Pattern: "*.docx"},
		},
	})
	if err != nil || path == "" {
		return "", err
	}
	path = withDocxExtension(path)
	if err := writeFileAtomic(path, data); err != nil {
		a.errorBox(a.ctx, "Magic ReWrite", fmt.Sprintf(
			"The revised document could not be saved to\n%s\n\n%v\n\nIf the file is open in Word, close it and try again.", path, err))
		return "", err
	}
	return path, nil
}

// docxName is the file name the dialog offers: the last part of the page's
// suggestion, with anything that cannot be in a Windows file name replaced.
func docxName(name string) string {
	if i := strings.LastIndexAny(name, `/\`); i >= 0 {
		name = name[i+1:]
	}
	name = strings.Map(func(r rune) rune {
		if r < 0x20 || strings.ContainsRune(`<>:"|?*`, r) {
			return '_'
		}
		return r
	}, strings.TrimSpace(name))
	name = strings.TrimRight(name, ". ")
	if name == "" || name == "_" {
		name = "revised"
	}
	return withDocxExtension(name)
}

// withDocxExtension adds .docx unless the name already ends in it. The
// dialog returns the name as typed, so "report" would otherwise be saved
// as a file Word does not recognise.
func withDocxExtension(path string) string {
	if strings.EqualFold(filepath.Ext(path), ".docx") {
		return path
	}
	return path + ".docx"
}

// isZip reports whether data starts like a zip archive, which every .docx is.
func isZip(data []byte) bool {
	return len(data) >= 4 && string(data[:4]) == "PK\x03\x04"
}

// writeFileAtomic writes data to a temporary file beside path and renames it
// into place, so a failed write never leaves a truncated document where a
// good one was.
func writeFileAtomic(path string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+".*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}
