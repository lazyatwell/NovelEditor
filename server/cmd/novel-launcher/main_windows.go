// The NSH process capability resolves companion programs on the host PATH.
// Set it for this child only, preserving normal installation and user directories.
package main

import (
	"os"
	"os/exec"
	"path/filepath"
)

func main() {
	executable, err := os.Executable()
	if err != nil {
		os.Exit(1)
	}
	directory := filepath.Dir(executable)
	environment := os.Getenv("PATH")
	if err = os.Setenv("PATH", directory+string(os.PathListSeparator)+environment); err != nil {
		os.Exit(1)
	}
	child := exec.Command(filepath.Join(directory, "NovelEditor-runtime.exe"), os.Args[1:]...)
	child.Dir = directory
	if err = child.Start(); err != nil {
		os.Exit(1)
	}
	if err = child.Process.Release(); err != nil {
		os.Exit(1)
	}
}
