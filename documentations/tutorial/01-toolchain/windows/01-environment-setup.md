---
title: 把工具备齐：Windows 上装 ARM GCC、CMake、OpenOCD 与 VS Code
description: 在 Windows 上把 ARM GCC、CMake、OpenOCD、Git 和 VS Code 一套装好并逐个验证，配上 ST-Link 驱动的两种装法和 PATH 的手动补配，您最后拿模板工程真编译一把，每条命令都打出了版本号，环境就算备齐了。
chapter: 1
order: 1
tags:
  - toolchain
  - windows
difficulty: beginner
---

# 把工具备齐：Windows 上装 ARM GCC、CMake、OpenOCD 与 VS Code

站导览[Windows 线：从装工具到烧录调试](./index)给您排好了路线，这一页就是路线上的第一站，咱们要把五样工具装好、验好。装桌面软件的时候，您一路点着下一步、同意条款就装完了，嵌入式工具链可没这么痛快，它更像一场笔者吃过苦头的小型战役呢。编译器的版本不对，您的代码就会跑飞。驱动装错了，下载器就认不出您的板子。路径里多了一个空格，构建就会在您最想不到的地方挂掉。笔者刚入门那会儿，光是让烧录这一步跑通了，就耗掉了笔者一个晚上。所以这一页咱们不急着写代码，咱们把工具装好、再挨个验过，后面编译烧录调试才不会反过来吃掉咱们的时间。

这一整套工具怎么配合，咱们拿一张图把关系看清楚。您写的 C 源码交给 ARM GCC 编译，CMake 和 `make` 管着编译的步骤，产出的固件再由 OpenOCD 通过 ST-Link 写进芯片。这一页要做的事，就是把链路上的每一段都装好、验好。

```mermaid
flowchart LR
    A[您写的 C 源码] --> B[ARM GCC 编译]
    C[CMake 与 make] --> B
    B --> D[固件 .elf 与 .bin]
    D --> E[OpenOCD]
    F[ST-Link 调试器] --> E
    E --> G[Blue Pill 上的 STM32F103C8T6]
```

## 开工前把硬件备齐

在咱们装软件之前，咱们得把手边的几样硬件备齐了。板子用 Blue Pill（板上焊的是 STM32F103C8T6 这颗芯片），调试器用 ST-Link V2（咱们大多数人手里是克隆版的），再加上四根母对母的杜邦线，和一根能传数据的 Micro-USB 线。您以后想看串口打印的话，再备一根几块钱的 USB-TTL 模块就行。选购时怎么分辨真假、要看哪些参数，[硬件准备](./07-hardware-appendix)那一页给您列全了，咱们这里只列最小的集合。

ST-Link 和 Blue Pill 的接法，咱们现在就把它定下来，因为它在整条 Windows 线里还要被咱们反复用上好几次。您照着 SWDIO 对 SWDIO、SWCLK 对 SWCLK、GND 对 GND 的名字接好它，剩下的那根 3.3V 咱们只在板子没有单独供电时才接。两路电源要是同时供了电，电流就会倒灌进您的板子，您的板子可能就这么废了。这个风险笔者放在这里提醒您，等[硬件准备](./07-hardware-appendix)讲供电的时候，咱们还会细说一次的。四根线的接法咱们也画成图，您对着接就不容易错：

```mermaid
flowchart LR
    subgraph ST[ST-Link V2]
        S1[SWDIO]
        S2[SWCLK]
        S3[GND]
        S4[3.3V]
    end
    subgraph BP[Blue Pill]
        B1[SWDIO]
        B2[SWCLK]
        B3[GND]
    end
    S1 -- 杜邦线 --> B1
    S2 -- 杜邦线 --> B2
    S3 -- 杜邦线 --> B3
    S4 -. 板子没有单独供电时才接 .-> BP
```

## 装 ARM GCC 交叉工具链

ARM GCC 是编译 STM32 代码的核心，也就是您常说的 `arm-none-eabi-gcc` 那一套。交叉编译的意思是编译在咱们的电脑上跑，产出的程序却跑在芯片上。这套工具链还自带了 `make`，咱们就不用再单独装它。

您去 [ARM GNU Toolchain 下载页](https://developer.arm.com/downloads/-/arm-gnu-toolchain-downloads)挑最新版的 Windows（mingw-w64，就是 Windows 下的那套编译环境，后文说的 MinGW 指的也是它）安装包，跑它的安装程序。安装路径笔者强烈建议您改成不带空格的目录，比如就用 `C:\Tools\gcc-arm` 这样的目录。您别图省事装进 `C:\Program Files\`，因为路径里的空格往后会在构建里给您出各种说不清的问题。安装时您勾上 Add path to environment variable，装完 PATH 就配好了。

装完之后您另开一个命令行窗口再验证，因为 PATH 的改动对已经开着的窗口不生效。

```cmd
arm-none-eabi-gcc --version
```

您看到它打印出一行类似 `arm-none-eabi-gcc (Arm GNU Toolchain 13.2.Rel1 ...) 13.2.1` 的版本号，ARM GCC 就算装好了。

## 装 CMake

CMake 的活是生成给 `make` 用的构建文件，编译这一下是 `make` 干的，这个分工您知道就好。您去 [CMake 官网下载页](https://cmake.org/download/)拿 Windows x64 的 `.msi` 安装包，跑起来安装就行了。安装选项里有一项您必须勾上。它的名字很长，写的是一段英文，意思是把 CMake 加进所有用户的系统 PATH，您照着勾就行。您要是漏勾了它，后面的命令行里就根本叫不出 `cmake`。

```cmd
cmake --version
```

您的版本号得不低于 3.16，因为咱们工程的 `CMakeLists.txt` 第一行写着 `cmake_minimum_required(VERSION 3.16)`，比它低的版本过不了配置那一步，您低了就重新下个新的。

## 装 OpenOCD

OpenOCD 是烧录和调试的桥梁，咱们靠它通过 ST-Link 把固件写进芯片。官方没给过 Windows 的预编译版，社区里用得最多的就是 xPack 打包的版本。您去 [xPack OpenOCD Releases](https://github.com/xpack-dev-tools/openocd-xpack/releases/)下一份 `xpack-openocd-*-win32-x64.zip`，您把它解压到 `C:\Tools\openocd` 里，确认里头的 `bin\openocd.exe` 还在，再把 `C:\Tools\openocd\bin` 塞进系统的 PATH。

```cmd
openocd --version
```

您能看到它打印出 `xPack Open On-Chip Debugger 0.12.0-...`，这一关就算过了。xPack 版的功能和官方 OpenOCD 是完全一样的，只是版本号多了个 xPack 后缀，您不必为此纠结。

## 装 Git 和 VS Code

剩下的 Git 和 VS Code 是通用工具，装起来就轻松了。您去 [Git for Windows](https://git-scm.com/)装 Git，安装选项保持默认的就好。VS Code 您去[官网](https://code.visualstudio.com/)装，把添加到 PATH、注册为默认编辑器这几项勾上了，省得您以后再手动配。

```cmd
git --version
code --version
```

两条命令都给您打印出了版本号，咱们就过关。

## 手动配 PATH（如果上面漏了）

要是哪个工具装的时候您没勾加进 PATH，就得手动补了。您按 `Win + R` 输入 `sysdm.cpl` 回车，在弹出的窗口里打开高级选项卡，点开环境变量那一栏的编辑入口，然后在系统变量的列表里找到 Path 这一栏，您点一下新建。这里要填的是两个 `bin` 目录，一个是装 ARM GCC 时的 `C:\Tools\gcc-arm\bin`，另一个是装 OpenOCD 时的 `C:\Tools\openocd\bin`。

这里有一处新手最容易吃亏的地方，它的根因就一句话：PATH 的改动只对新开的窗口生效。您改完之后，把所有已经开着的命令行窗口连同 VS Code 统统关掉重开，否则新窗口里能跑的命令，老窗口里还是那句您熟悉的不是内部或外部命令，能把人逼疯的。重开之后您用 `where arm-none-eabi-gcc`、`where openocd` 各验一遍，每条都打印出了完整路径，这一关才算过了。

## ST-Link 驱动：官方驱动和克隆版的 Zadig

您把 ST-Link 插上电脑之后，Windows 还得认得了它才行，所以咱们还得装驱动。您手里的 ST-Link 是官方版还是克隆版，决定了该装哪一种驱动。

官方 ST-Link 走的是 ST 官方驱动。您去 [STSW-LINK009](https://www.st.com/en/development-tools/stsw-link009.html) 下载（ST 官网可能要求您登录之后才能下载的），解压后在 64 位的系统里跑 `dpinst_amd64.exe`。装完驱动您插上 ST-Link，在设备管理器的通用串行总线设备里能看到 `STMicroelectronics STLink dongle`，图标上没有黄色感叹号的话，那就是正常了。

大多数人买的便宜 ST-Link V2 是克隆版，它们的 USB 芯片 VID/PID（USB 设备的厂商编号和产品编号，驱动就靠您设备上报的这两串号码认设备）跟官方的不一样，所以 STSW-LINK009 根本认不出来。您要是看到设备管理器里一片黄色的感叹号，OpenOCD 又报了 `LIBUSB_ERROR_NOT_FOUND`，根子多半就出在驱动没换的这一步。解法是拿 [Zadig](https://zadig.akeo.ie/)把驱动换成 WinUSB（它是 Windows 自带驱动之外的一类通用 USB 驱动，OpenOCD 就是靠它访问 ST-Link 的）：您点开 Options 菜单，把里面的 List All Devices 勾上了，在下拉里找到 ST-Link 的那一项，您把驱动选成 WinUSB，再点了 Replace Driver，它就换好了。

::: warning 换 WinUSB 是有代价的，您换之前得知道
换了驱动之后，ST 官方的那套工具（STM32CubeProgrammer 之类）就认不出这个 ST-Link 了，因为它们只认官方的驱动。咱们走 OpenOCD 路线用 WinUSB 没有问题，但哪天您想切回官方工具，就得用 Zadig 把您的驱动再换回去。两种驱动对应的是两条路线，您别把它们混着用了。
:::

## VS Code 扩展和 Cortex-Debug

VS Code 装好了之后，咱们再装三个扩展。Cortex-Debug（`marus25.cortex-debug`）管的是 ARM 调试，C/C++（`ms-vscode.cpptools`）管的是代码的智能提示，CMake Tools（`ms-vscode.cmake-tools`）管 CMake 的集成。您在命令行里一把装是最快的：

```cmd
code --install-extension marus25.cortex-debug
code --install-extension ms-vscode.cpptools
code --install-extension ms-vscode.cmake-tools
```

扩展装好了之后，您就算把 VS Code 这一边备齐了。

Cortex-Debug 跑起来要找的是 `arm-none-eabi-gdb` 和 `openocd`。前面的 PATH 您配好了，它自己就能替您找到要用的工具，您啥都不用再设了。万一路径没生效（多半是您没重开 VS Code），您就在 `settings.json` 里手动指一下：

```json
{
    "cortex-debug.armToolchainPath": "C:/Tools/gcc-arm/bin",
    "cortex-debug.openOCDPath": "C:/Tools/openocd/bin/openocd.exe"
}
```

JSON 里的路径必须用正斜杠 `/` 或双反斜杠 `\\`，因为单反斜杠在 JSON 里是转义用的字符，您写成 `C:\Tools\...` 的话会让路径解析直接废掉。笔者见过不止一个人在这里耗了半天，您留意一下。

## 一键体检：环境到底装好没有

工具一多了，咱们一个个验就容易漏。笔者把体检命令拢成了一组，您挨个跑一遍：`arm-none-eabi-gcc --version`、`arm-none-eabi-gdb --version`、`cmake --version`、`make --version`、`openocd --version`、`git --version`，每一条都该给您打印出版本号。`make` 这个命令笔者得单独跟您说一句，它随 ARM GCC 一起来了，您不用单独装，`where make` 打印出的路径应该和 `arm-none-eabi-gcc` 在同一个 `bin` 里。

工具齐了，咱们拿模板工程真编译一把，模板编出了固件、各条命令都打印出了预期的版本号，咱们这套环境才算备齐。您把仓库拉下来，再初始化了子模块（HAL 库是 ST 的硬件抽象层库，后面所有章节的代码都靠它，它就住在仓库的子模块里，咱们漏了这一步，编译就会报找不到头文件的错）：

```cmd
git clone <仓库地址> ST-Forge
cd ST-Forge
git submodule update --init --recursive
cd project\0_template
mkdir build && cd build
cmake -G "MinGW Makefiles" ..
make
```

您跑 `cmake` 这一步必须带上 `-G "MinGW Makefiles"`，这是 Windows 上最容易翻车的地方。因为 CMake 在 Windows 上默认挑的是 Visual Studio 生成器，您省掉了这个参数，它就会生成 `.sln`、`.vcxproj` 那套 VS 的工程文件，`make` 根本用不了，编译就直接挂了。MinGW 就是随 ARM GCC 一起装进您电脑的那套 Windows 编译环境，`make` 就在它的 `bin` 里，所以指给 CMake 的这个生成器，正好对得上咱们前面装好的工具。本教程往后的所有 `cmake` 命令都默认带着这个 `-G`，您照着敲就行。

编译成功时您会在末尾看到这几行，其中 `text data bss dec hex` 那一行就是咱们程序占用的 Flash 和 RAM 的体检表：

```output
[100%] Built target STM32F1.elf
Generating STM32F1.bin
   text    data     bss     dec     hex filename
    ...      ...     ...     ...     ... STM32F1.elf
```

您能走到这一步的话，ARM GCC、CMake、make、HAL 子模块就都验过了。烧录那一步要接上您的硬件，咱们留到[编译与烧录](./04-build-and-flash)那一页，连 OpenOCD 一起讲给您。

## 这一套里最容易出错的地方，出错时怎么认

环境这一路出的问题，多数的根子在工具没配到位，代码本身倒是没错的。笔者把高频的几种拢在了这里，每种都带上了它的现象和处理办法，您排障时对着认就行。

您敲 `arm-none-eabi-gcc` 报了不是内部或外部命令，它的根因就两个，一个是您没把工具装进 `C:\Tools\gcc-arm\bin`，另一个是 PATH 没给您配上，您用 `where arm-none-eabi-gcc` 验一下就知道了，它打印不出路径就是 PATH 的问题。照着上面的手动配 PATH 补上了，窗口重开之后再试一次就好了。

您跑完 `cmake ..` 发现 build 目录里冒出了 `.sln` 文件，就是漏了 `-G "MinGW Makefiles"`，CMake 跑去用了 Visual Studio 生成器。解法是把 build 目录整个删掉了重新来，这一回您带上 `-G` 就行。您要是不把老缓存删干净，新的参数也未必就生效了。

烧录时报了 `LIBUSB_ERROR_NOT_FOUND` 找不到设备，您回到上面克隆版 ST-Link 那一段看看，多半是驱动没换成 WinUSB 的缘故。

编译报了 `stm32f1xx_hal.h: No such file or directory`，是子模块没拉下来的缘故，您跑一遍 `git submodule update --init --recursive` 就补上了。

项目的路径里带了空格（比如放在 `C:\Users\My User\Documents\` 这样的位置）就会导致莫名其妙的 `No such file or directory`。您把项目挪到无空格的路径，比如就挪去 `C:\Projects\ST-Forge` 这样的地方，以后就一劳永逸了。

## 命令速查

| 干什么 | 命令 |
| --- | --- |
| 验 ARM GCC | `arm-none-eabi-gcc --version` |
| 验 CMake | `cmake --version` |
| 验 make | `make --version` |
| 验 OpenOCD | `openocd --version` |
| 看工具在哪 | `where <命令名>` |
| 配工程（Windows 必带 -G） | `cmake -G "MinGW Makefiles" ..` |
| 编译 | `make` |

## 参考资料

- [ARM GNU Toolchain 下载](https://developer.arm.com/downloads/-/arm-gnu-toolchain-downloads)
- [CMake 官方下载](https://cmake.org/download/)
- [xPack OpenOCD Releases](https://github.com/xpack-dev-tools/openocd-xpack/releases/)
- [Git for Windows](https://git-scm.com/) · [VS Code 官网](https://code.visualstudio.com/)
- [STSW-LINK009 驱动](https://www.st.com/en/development-tools/stsw-link009.html) · [Zadig](https://zadig.akeo.ie/)
