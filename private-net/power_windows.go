package main

import (
	"golang.org/x/sys/windows"
	"sync/atomic"
	"time"
	"unsafe"
)

var kernel = windows.NewLazySystemDLL("kernel32.dll")
var getPower = kernel.NewProc("GetSystemPowerStatus")
var preventIdle = kernel.NewProc("SetThreadExecutionState")

type sleepGuard struct {
	enable atomic.Bool
	next   time.Time
}

func newSleepGuard() *sleepGuard { return &sleepGuard{} }

// A one-time reset, never an enduring change to the power plan or display.
func (g *sleepGuard) tick(online bool) {
	if !online || !g.enable.Load() || time.Now().Before(g.next) {
		return
	}
	g.next = time.Now().Add(28 * time.Second)
	var status [3]uint32
	ok, _, _ := getPower.Call(uintptr(unsafe.Pointer(&status[0])))
	if ok != 0 && status[0]&0xff == 1 {
		_, _, _ = preventIdle.Call(1)
	}
}
