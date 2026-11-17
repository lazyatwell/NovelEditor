// The Windows NSH host grants only this companion executable. Session data travels via pipes.
package main

import (
	"encoding/base64"
	"errors"
	"fmt"
	"golang.org/x/sys/windows"
	"io"
	"os"
	"unsafe"
)

func convert() error {
	if len(os.Args) != 2 {
		return errors.New("expected protect or unprotect")
	}
	b, err := io.ReadAll(io.LimitReader(os.Stdin, 16385))
	if err != nil || len(b) == 0 || len(b) > 16384 {
		return errors.New("invalid input")
	}
	decrypt := os.Args[1] == "unprotect"
	if !decrypt && os.Args[1] != "protect" {
		return errors.New("unknown operation")
	}
	if decrypt {
		b, err = base64.StdEncoding.DecodeString(string(b))
		if err != nil || len(b) == 0 {
			return errors.New("invalid ciphertext")
		}
	}
	in := windows.DataBlob{Size: uint32(len(b)), Data: &b[0]}
	var out windows.DataBlob
	if decrypt {
		err = windows.CryptUnprotectData(&in, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &out)
	} else {
		err = windows.CryptProtectData(&in, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &out)
	}
	if err != nil {
		return err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	result := unsafe.Slice(out.Data, int(out.Size))
	if decrypt {
		_, err = os.Stdout.Write(result)
	} else {
		_, err = io.WriteString(os.Stdout, base64.StdEncoding.EncodeToString(result))
	}
	return err
}
func main() {
	if err := convert(); err != nil {
		fmt.Fprintln(os.Stderr, "Windows session protection failed")
		os.Exit(1)
	}
}
