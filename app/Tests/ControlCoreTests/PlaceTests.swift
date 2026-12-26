import CoreGraphics
import Testing
@testable import ControlCore

// The two screens it went wrong on: a laptop with the Dock at its right, and a
// larger one to its left and above.
private let laptop = Room(frame: CGRect(x: 0, y: 0, width: 1280, height: 832), usable: CGRect(x: 0, y: 0, width: 1223, height: 803))
private let large = Room(frame: CGRect(x: -2560, y: 396, width: 2560, height: 1440), usable: CGRect(x: -2560, y: 396, width: 2560, height: 1410))

private func window(_ x: CGFloat, _ y: CGFloat, height: CGFloat = 560) -> CGRect { CGRect(x: x, y: y, width: 380, height: height) }

@Test("原来的位置还在某块屏幕里，就放回原处，不管哪块是主屏幕")
func putsTheWindowBack() {
    #expect(placeKept(window(819, 103), in: [large, laptop]) == window(819, 103))
    #expect(placeKept(window(-576, 756), in: [laptop, large]) == window(-576, 756))
}

@Test("程序坞或菜单栏挡住的，挪到露出来为止")
func movesOutFromUnderTheDock() {
    #expect(placeKept(window(890, 103), in: [laptop]) == window(843, 103))
    #expect(placeKept(window(100, 260), in: [laptop]) == window(100, 243))
    #expect(placeKept(window(-20, -10), in: [laptop]) == window(0, 0))
}

@Test("窗口比屏幕还高时，保证标题那一行看得见")
func keepsTheTitleInSight() {
    #expect(placeKept(window(0, 0, height: 900), in: [laptop])?.maxY == 803)
}

@Test("那块屏幕已经拔掉了，交给系统安排")
func leavesAMissingScreenToMacOS() {
    #expect(placeKept(window(-576, 756), in: [laptop]) == nil)
    #expect(placeKept(window(0, 0), in: []) == nil)
}

@Test("读系统存下的位置；看不懂的当作没有")
func readsSavedFrames() {
    #expect(savedFrame("819 103 380 560 0 0 1280 803 ") == window(819, 103))
    #expect(savedFrame("-576 756 380 560 -2560 396 2560 1410 ") == window(-576, 756))
    for bad in ["", "819 103 380", "a b c d", "0 0 0 0 0 0 1280 803", "nan 0 380 560"] {
        #expect(savedFrame(bad) == nil, "\(bad)")
    }
}
