---
title: 把工具备齐：WSL 上装 ARM GCC、CMake、OpenOCD 与 VS Code
description: 在 WSL 里一条命令装齐交叉编译器、构建工具和烧录器，配好 VS Code 远程开发，再把 ST-Link 从 Windows 透传进来，最后编译一次模板工程确认整条链路通了。
chapter: 1
order: 1
tags:
  - toolchain
  - wsl
difficulty: beginner
---

# 把工具备齐：WSL 上装 ARM GCC、CMake、OpenOCD 与 VS Code

WSL2 其实是个虚拟机，它默认看不见插在 Windows 上的 USB 设备，那 ST-Link 调试器要怎么递进来？这一页就回答这个问题。笔者陪您装齐四样工具，交叉编译器、构建系统、烧录器这三样咱们交给 apt 一次装上，编辑器 VS Code 由您在 Windows 侧单独装，VS Code 和 WSL 之间的通道也一并连好，然后让您的 WSL 看得见 ST-Link，咱们最后拿模板工程真编译一次，确认整条链路是通的。原生 Linux（Ubuntu/Debian）的读者走的也是同一条路，中间只是省掉 USB 透传的部分，其余的步骤照走不误。笔者提前交代一下包数，免得您待会儿对不上：您跑 `apt install` 时系统会装进六个包，除了刚才数过的三样，剩下的 make、git、build-essential 是随行装上的基础件，后面笔者挨个报名的时候您就能对上数了。

值得走的原因很简单，因为 Linux 下装工具链就一条 `apt` 命令的事，装好了它们就在 PATH 里，您不用下安装包，也不用您去配环境变量。Windows 路线上折腾 PATH 的那些功夫，咱们这边一次也没花过，笔者可以作证。麻烦的地方只有一处，就是开头说的 USB 问题，笔者把它单独放在中间的一节，您到时候跟着命令走就行。

## 手边要有的东西

板子和线咱们在[硬件准备](./07-hardware-appendix)里逐样清点过，您手边备齐一块 Blue Pill 开发板（STM32F103C8T6）、一个 ST-Link V2 调试器、四根母对母杜邦线和一根能传数据的 Micro-USB 线，就可以开工了。接线的事笔者只提醒一句要紧的：SWDIO 对 SWDIO、SWCLK 对 SWCLK、GND 对 GND，3.3V 只在板子没有单独供电的时候才接，两路同时供电的话电流会倒灌，板子可能就烧了。

## 一条命令装齐工具链

打开您的 WSL 终端，您把下面的命令交给系统，它会把编译、构建、烧录要用的东西一次性拉下来：

```bash
sudo apt update
sudo apt install -y gcc-arm-none-eabi cmake make openocd git build-essential
```

刚才的命令装进来的东西，笔者挨个给您报一遍名。`gcc-arm-none-eabi` 是咱们要用的 ARM 交叉编译器，它对应的命令名叫 `arm-none-eabi-gcc`，它做的事是在咱们手头的 x86 电脑上编译出 ARM 芯片能执行的代码，因为板子上的 Cortex-M3 芯片自己没有条件跑编译器。CMake 负责把工程的组织方式翻译成构建脚本，make 按翻译出来的脚本一步步执行编译，OpenOCD 是烧录和调试用的服务程序，后面把固件写进板子、把调试器连上芯片的活，靠的都是它。git 和 build-essential 您的系统里多半已经有了，没有的话顺手装上就好。

您装完了就验一遍，四条命令各查其中的一个工具，能打印出版本号的就算过了：

```bash
arm-none-eabi-gcc --version   # ARM 交叉编译器
cmake --version               # 需要 >= 3.16,Ubuntu 20.04+ 自带的就够
make --version
openocd --version
```

哪条命令报了 `command not found`，多半是安装中断了，您把上面的 `apt install` 重跑一遍就好。咱们验的时候四样都报出了版本号，就说明工具链本身没欠什么，您也用不着另配软件源。版本号里只有一条要留意的：咱们用的 CMake 得在 3.16 以上，您系统要是 Ubuntu 20.04+，它自带的就够，低于这个数的话，报错清单里给了您升级的办法。

## VS Code 装在 Windows，用远程模式连进来

这里有个反直觉的安排，笔者得提前跟您说清：VS Code 的本体装在 Windows 那边，WSL 里不用您装。咱们靠一个叫 Remote-WSL 的扩展（包名 `ms-vscode-remote.remote-wsl`）把两边接起来，咱们的代码文件放在 Linux 侧，编辑器的界面显示在 Windows 侧。这样编辑器吃得到 Windows 的图形界面，而编译和调试又跑在 Linux 侧，两边的长处都用上了。

您在 Windows 的 PowerShell 里装编辑器和四个扩展：

```powershell
# 在 Windows PowerShell 里执行
code --install-extension ms-vscode-remote.remote-wsl
code --install-extension marus25.cortex-debug
code --install-extension ms-vscode.cpptools
code --install-extension ms-vscode.cmake-tools
```

后三个扩展也各有各的差事：Cortex-Debug 负责对接咱们要用的调试器，C/C++ 提供的补全和跳转写代码时离不开，CMake Tools 管的是构建按钮。都装好了以后，您在 WSL 终端里进到项目目录敲 `code .`，VS Code 就会以 WSL 的模式打开这个目录，左下角出现了 WSL 的字样就算连上了。

## 让 ST-Link 能被看见

工具装齐了，接下来是本页的重头戏：ST-Link 的 USB 访问。您插上 ST-Link 之后，在您的 WSL 里验一下它能不能被看见：

```bash
lsusb | grep -i ST-LINK
```

能打印出一行带 `ST-LINK` 字样的结果，说明设备已经在了。这行里您还会看到形如 `0483:3748` 的 ID，`0483` 是意法半导体（ST）在 USB 体系里的厂商编号，您看到它就又确认了一遍这是 ST 的设备，冒号后面那截是您手里这颗芯片调试器的具体型号。您可以直接跳去下面的编译部分。什么都没打出来的话，情况就分成了两种，笔者按您的系统分开讲。

### 原生 Linux：写一条 udev 规则

udev 是 Linux 内核的设备管理服务，设备插进来的时候，它其实是在按规则文件决定给谁什么权限。Linux 默认不给您直接访问 USB 设备的权限，所以 ST-Link 插上了 OpenOCD 却多半会报权限不够。咱们写一条规则，放行 ST-Link 这一类的设备：

```bash
sudo tee /etc/udev/rules.d/49-stlinkv2.rules > /dev/null << 'EOF'
# ST-Link V2 / V2-1 / V3 常见型号
SUBSYSTEMS=="usb", ATTRS{idVendor}=="0483", ATTRS{idProduct}=="3748", MODE:="0666"
SUBSYSTEMS=="usb", ATTRS{idVendor}=="0483", ATTRS{idProduct}=="374b", MODE:="0666"
SUBSYSTEMS=="usb", ATTRS{idVendor}=="0483", ATTRS{idProduct}=="374f", MODE:="0666"
SUBSYSTEMS=="usb", ATTRS{idVendor}=="0483", ATTRS{idProduct}=="3753", MODE:="0666"
EOF
sudo udevadm control --reload-rules
sudo udevadm trigger
```

规则生效了以后，您把 ST-Link 拔下来重新插一次，再跑一遍您的 `lsusb | grep -i ST-LINK`，就能看到它了，OpenOCD 也能访问了。这是配一次、永久生效的方案，笔者配完就没再碰过权限问题。临时的办法是每次插拔后手动 `sudo chmod 666` 那个设备节点，只是咱们谁都不想每回敲一遍。

### WSL2：用 usbipd 把设备透传进来

WSL2 的读者走的是另一条路。WSL2 其实跑在一个轻量虚拟机里，咱们在 WSL 里看到的硬件都是虚拟出来的，插在 Windows 上的 USB 设备它一概看不见。微软给的办法是 `usbipd-win` 这个工具，它在 Windows 侧把您指定的设备转发给 WSL，这个过程大家一般叫它透传。

您在 Windows 侧装工具，PowerShell 要以管理员的身份运行：

```powershell
# Windows PowerShell(管理员)
winget install --interactive --exact dorssel.usbipd-win
```

接着您到 WSL 里装上 USB 支持的一套东西：

```bash
sudo apt install -y linux-tools-generic hwdata
sudo update-alternatives --install /usr/local/bin/usbip usbip /usr/lib/linux-tools/*-generic/usbip 20
```

然后是每次要用 ST-Link 时您都得走一遍的动作：您在管理员的 PowerShell 里列出设备，找到 ST-Link 的 BUSID（比如 `1-2`），把它 attach 给咱们的 WSL：

```powershell
# Windows PowerShell(管理员)
usbipd wsl list              # 列出所有 USB 设备,找到 ST-Link 的 BUSID,比如 1-2
usbipd wsl attach --busid 1-2
```

attach 完了回到 WSL，这时您跑 `lsusb | grep -i ST-LINK` 才看得到它。最后还有权限的一步，模板工程里笔者留了一个脚本，您跑一下，它就把 ST-Link 的设备节点权限放开了：

```bash
cd /path/to/ST-Forge/project/0_template
./chmod_usb.sh
```

::: warning
这个透传是不持久的。每次重新插拔 ST-Link 的话，或者 WSL 重启了，您都得重新执行 `usbipd wsl attach` 和 `./chmod_usb.sh`。这是 WSL2 路线最烦人的一步，笔者不替它粉饰：嫌折腾的话，您直接走 Windows 原生的路径更省心。
:::

## 编译一把，验整条链路

工具和设备都到位了，咱们拿模板工程真编译一次，把交叉编译器、CMake、HAL 库的整条链当场验一遍。HAL（硬件抽象层）是 ST 提供的库，咱们写的代码通过它操作芯片的寄存器，它以 git 子模块的形式放在仓库里，所以克隆了仓库之后必须初始化子模块，漏了这步的话编译时会报找不到头文件。

```bash
git clone <仓库地址> ST-Forge
cd ST-Forge
git submodule update --init --recursive
cd project/0_template
mkdir -p build && cd build
cmake ..
make
```

这里有个和 Windows 路线不同的地方要注意：Linux 下 `cmake ..` 不用带 `-G "MinGW Makefiles"` 这样的生成器参数，Linux 默认生成的就是 Unix Makefiles，直接 `make` 就跑起来了。Windows 上必须带 `-G` 的那个麻烦，咱们这边不存在。

编译成功的末尾，您会看到这么几行，那行 `text data bss` 就是固件在 Flash 和 RAM 上的占用：

```
[100%] Built target STM32F1.elf
Generating STM32F1.bin
   text    data     bss     dec     hex filename
   ...      ...     ...     ...     ... STM32F1.elf
```

走到了这儿，笔者可以跟您确认：编译这一步真跑成了，工具链、CMake、HAL 子模块每一环都验证过了。固件怎么烧进板子的问题，笔者连同 OpenOCD 的用法一起放在[编译与烧录](./04-build-and-flash)里讲，调试怎么连的问题，咱们放在[调试](./05-debugging)里。下一页咱们进[工程骨架导览](./02-project-structure)，看看模板里的每个文件都管什么。

## 这一路最容易碰上的报错

`bash: arm-none-eabi-gcc: command not found`：这说明是工具没有装上的问题，您用 `sudo apt install -y gcc-arm-none-eabi` 补装就好。装了还找不到的话，您就查 `echo $PATH` 里有没有 `/usr/bin`。

`Error: libusb_open() failed with LIBUSB_ERROR_ACCESS`：这是 USB 的权限没放开。原生 Linux 走上面的 udev 规则，WSL 的话您跑一遍 `chmod_usb.sh`。这一类的报错在 Linux 路线上出现得最多。

WSL 里 `lsusb` 看不到 ST-Link：这说明您还没有执行 Windows 侧的透传命令，也就是您要跑的 `usbipd wsl attach`。WSL2 是看不见 Windows 的 USB 设备的，透传的步骤绕不过去。

您那边的 `cmake --version` 低于 3.16：这是老系统上才有的情况。用 Kitware 官方源、`pip install cmake` 或 `snap install cmake` 装个新的就好。

`stm32f1xx_hal.h: No such file or directory`：多半是子模块没拉全了，您跑 `git submodule update --init --recursive` 补上就好。

## 命令速查

咱们把常用的命令归拢在这儿，忘了就回来查：

| 干什么 | 命令 |
| --- | --- |
| 装工具链（一次） | `sudo apt install -y gcc-arm-none-eabi cmake make openocd git build-essential` |
| 验编译器 | `arm-none-eabi-gcc --version` |
| 看 ST-Link 在不在 | `lsusb \| grep -i ST-LINK` |
| 配工程 | `cmake ..`（Linux 不用带 -G） |
| 编译 | `make` |

## 参考资料

- [ARM GNU 工具链下载页](https://developer.arm.com/downloads/-/arm-gnu-toolchain-downloads)
- [CMake 官方文档](https://cmake.org/documentation/) · [OpenOCD 文档](http://openocd.org/documentation/)
- [WSL 连接 USB 设备（微软官方）](https://learn.microsoft.com/zh-cn/windows/wsl/connect-usb) · [usbipd-win](https://github.com/dorssel/usbipd-win)
