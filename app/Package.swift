// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "CCpointControl",
    platforms: [.macOS(.v14)],
    targets: [
        .target(name: "ControlCore"),
        .testTarget(name: "ControlCoreTests", dependencies: ["ControlCore"]),
    ]
)
