---
title: 工程骨架导览：模板里有什么，细节去哪几页看
description: 把黄金模板 project/0_template 的目录按“谁动它”分成四层看一遍，指清楚每一层的细节在主线黄金模板一章的哪几页，再给出在这条 WSL 线里确认目录齐全、确认 HAL 子模块拉全的检查命令。
chapter: 1
order: 2
tags:
  - toolchain
  - wsl
difficulty: beginner
---

# 工程骨架导览：模板里有什么，细节去哪几页看

上一页咱们把 ARM GCC、CMake、OpenOCD 都装进了 WSL，VS Code 则装在 Windows 那边、用远程模式连了进来，工具齐了，接下来咱们该打开模板工程认认路。笔者在这一页不逐个文件讲细节，只带您办两件事，咱们把骨架按层看清，再记下每层的细节写在主线哪几页。往后您想动的文件按层找就行，每层的细节归哪几页讲，咱们下面都会指到。

咱们所在的 WSL 线管的是把工具装好、把固件写进板子，原理和逐个文件的细讲则归另一批正章，咱们把它们统称主线，也就是 foundations 那边讲芯片、处理器、内存的各章。主线里讲模板的那一章咱们已经写好也验收过了，链接放在了[黄金模板](../../00-foundations/05-golden-template/index)一章，那边逐个文件地讲。咱们这一页跟它分工，管的是一张分层地图，外加 WSL 线特有的检查操作。

## 模板骨架分四层

模板住在仓库的 `project/0_template/` 下，咱们按谁来动它分了四层。您动笔的应用是一层，复制一百次也不必动的公共底座是一层，管编译和链接的构建配置是一层，围着咱们转的配套帮手算是外围的第四层。

第一层是您动笔的应用，眼下咱们只数到 `main.c` 一份文件，您以后的点灯逻辑、传感器读取都写在这里头。这一层的每一行在讲什么，本线的[下一篇代码走读](./03-code-walkthrough)带您逐行指路，主线里的细讲归[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main) 那一页。

第二层是咱们不去动的公共底座，`firmware/` 目录收了三样。`system.c` 配的是系统时钟怎么起，`stm32f1xx_hal_conf.h` 定的是 HAL 库里哪些模块参与编译，`STM32F103C8TX_FLASH.ld` 是管内存地图的链接脚本，代码在芯片的两块内存里各住哪儿，由它说了算。您复制新工程时三样基本不动，链接脚本您要真想动，动手前咱们值得去看[链接脚本那一页](../../00-foundations/05-golden-template/03-linker-script)，底座和 main.c 的分工也在[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main) 里。

第三层咱们叫它构建配置，构建的活归一份 `CMakeLists.txt`。它把交叉编译的目标定成 ARM 芯片，编译选项怎么给、链接时用哪个脚本也都归它管，咱们敲一条 `make` 就能干活，靠的就是它。这个文件从头到尾的讲法在[CMakeLists 那一页](../../00-foundations/05-golden-template/02-cmakelists)，源文件是怎么一步步走成固件的，[编译链路](../../00-foundations/05-golden-template/06-build-chain)那一页里咱们接着讲。

第四层是围着咱们转的配套帮手。`tools/check.sh` 给您一条命令自检工具链和依赖，`.vscode/launch.json` 供您的调试器用，`README.md` 是模板自带的说明书。`chmod_usb.sh` 是 WSL 线专属的帮手，它干的是给 ST-Link（ST 出的调试烧录器）放 USB 权限的活，[编译与烧录](./04-build-and-flash)那一页会带您跑它。编译产物统一进了 `build/` 目录，`build/` 里的 ELF、BIN、MAP 三个产物各干什么，[编译链路](../../00-foundations/05-golden-template/06-build-chain)里讲了。您要复制模板起新工程、想知道自检脚本怎么用，这些事咱们留给[复制起步那一页](../../00-foundations/05-golden-template/05-copy-and-tools)讲。

咱们在模板目录里翻不到 HAL 库和 CMSIS 启动文件，它们是 ST 官方的 STM32CubeF1，以 git 子模块的形式住在仓库根的 `third_party/STM32CubeF1/`。CMSIS（ARM 定的 Cortex 芯片软件接口标准）是其中的软件接口层，咱们要用的启动文件就归这一层收着。装环境那一页让您跑过 `git submodule update --init --recursive`，您跑没跑全，下一节的命令当场就能替您验出来。

四层的成员和它们的去处，咱们给您收成一张对照表，您往后查起来就快了：

| 层 | 里面的文件 | 细节讲在哪 |
| --- | --- | --- |
| 您动笔的应用 | `main.c` | 本线[代码走读](./03-code-walkthrough)、主线[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main) |
| 公共底座 | `firmware/` 下的 `system.c`、`stm32f1xx_hal_conf.h`、`STM32F103C8TX_FLASH.ld` | 主线[链接脚本那一页](../../00-foundations/05-golden-template/03-linker-script)与[公共底座与 main.c](../../00-foundations/05-golden-template/04-firmware-and-main) |
| 构建配置 | `CMakeLists.txt` | 主线[CMakeLists 那一页](../../00-foundations/05-golden-template/02-cmakelists)与[编译链路](../../00-foundations/05-golden-template/06-build-chain) |
| 配套帮手 | `tools/check.sh`、`.vscode/launch.json`、`README.md`、`chmod_usb.sh`、`build/` | 主线[复制起步那一页](../../00-foundations/05-golden-template/05-copy-and-tools)与[编译链路](../../00-foundations/05-golden-template/06-build-chain)，`chmod_usb.sh` 在本线[编译与烧录](./04-build-and-flash) |

表里的 `build/` 值得咱们单独交代一句。您克隆下来的仓库里没有它，它是您跑完第一次编译才生出来的目录，装的是编译产物，您删了它也不心疼，下次编译它又给您长回来。笔者写这一页时看了一眼，眼下的检出里确实还没有它，等您编完第一版固件它就出现了。

## 在 WSL 的系统里确认目录齐全

您的工具装完了、仓库也克隆完了，咱们值得花一分钟把目录验齐，后面的编译烧录就不至于卡在缺文件上。下面的命令笔者都在 WSL 里真跑过，输出的结果原样贴在这里，您跑出来的应当一致。

咱们拿 `ls` 看模板目录齐不齐：

```bash
ls -A project/0_template
```

```output
.vscode
CMakeLists.txt
README.md
chmod_usb.sh
firmware
main.c
tools
```

咱们用的是 `ls` 的 `-A` 参数，它把点开头的隐藏目录也列了出来，`.vscode` 是一个现成的例子，普通的 `ls` 会把它们藏起来，您对清单的时候别漏了它。

公共底座的三件套，咱们也看一眼：

```bash
ls -A project/0_template/firmware
```

```output
STM32F103C8TX_FLASH.ld
stm32f1xx_hal_conf.h
system.c
```

HAL 的子模块咱们单独验。子模块没拉全的话，报错要到了编译阶段才冒出来，到时候咱们隔着构建系统不好追，不如咱们现在就问那个头文件在不在：

```bash
test -f third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Inc/stm32f1xx_hal.h && echo "stm32f1xx_hal.h 在，子模块拉全了" || echo "stm32f1xx_hal.h 不在，子模块没拉全"
```

```output
stm32f1xx_hal.h 在，子模块拉全了
```

嫌一条条看麻烦的话，咱们还有一条 `find` 命令把模板的两层目录一次打出来，您拿它跟下面的输出比一眼：

```bash
find project/0_template -maxdepth 2 | sort
```

```output
project/0_template
project/0_template/.vscode
project/0_template/.vscode/launch.json
project/0_template/CMakeLists.txt
project/0_template/README.md
project/0_template/chmod_usb.sh
project/0_template/firmware
project/0_template/firmware/STM32F103C8TX_FLASH.ld
project/0_template/firmware/stm32f1xx_hal_conf.h
project/0_template/firmware/system.c
project/0_template/main.c
project/0_template/tools
project/0_template/tools/check.sh
```

四条都对上了，骨架就算验齐了。`tools/` 里咱们要能找到 `check.sh`，`.vscode/` 里您要能找到 `launch.json`，两份小文件您顺路打开看看就行。

::: warning 编译阶段常见的三个报错，来路都在刚才的分层里
您编译时要是报 `region 'FLASH' overflowed`，那是代码塞爆了 Blue Pill 的 64 KB Flash，您去 `stm32f1xx_hal_conf.h` 注释掉用不到的 HAL 模块，或者您把优化级别换成 `-Os` 省空间。您要是报 `stm32f1xx_hal.h: No such file or directory`，那是子模块没拉全而头文件找不到，您拿前面用来验子模块的 `test` 命令再验一下，缺了就补跑 `git submodule update --init --recursive`。您要是报 `undefined reference to 'main'`，那是 `main` 函数没写而链接器找不到入口，或者 `CMakeLists.txt` 的源文件列表里漏了 `main.c`，您补上就好。三个报错对应的都是刚才的分层，您找到了就回那一层去改。
:::

这套检查您不用天天跑，您克隆完仓库跑一次，换电脑或者换 WSL 发行版的时候再跑一次就够，编译报了找不到头文件的错，您再回头跑验子模块的命令。

骨架咱们认完了，接下来[代码走读](./03-code-walkthrough)带您进 `main.c`，逐行告诉您每一行归主线哪几页讲。
